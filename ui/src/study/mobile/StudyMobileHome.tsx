import { Icon } from "../../components/Icon";
import { cardStats, elapsedSeconds, formatClock, formatStudyDuration, studyStats } from "../studyData";
import type { StudyData, StudyDocument } from "../studyData";
import { useStudyNow } from "./mobileHooks";
import { StudyMenuTrigger, useStudyMenu } from "../StudyContextMenu";
import type { StudyMenuAction } from "../StudyContextMenu";
import { conversationMenuActions, documentMenuActions, subjectMenuActions } from "../studyMenu";
import type { StudyMenuDeps } from "../studyMenu";

const excerpt = (text: string, max = 110): string => {
  const clean = text.replace(/\s+/g, " ").trim();
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
};

const formatDate = (timestamp: number) => new Date(timestamp).toLocaleDateString();

/** Touch-first Study dashboard. It points to the next useful action instead
 *  of showing a desktop statistics page on a phone. */
export function StudyMobileHome({
  data,
  openTabs,
  onNewChat,
  onOpenChat,
  onOpenDocument,
  onOpenSubject,
  onOpenLibrary,
  onOpenPracticeTab,
  onOpenFocus,
  onPractice,
  onChange,
  onNotice,
}: {
  data: StudyData;
  openTabs: string[];
  onNewChat: () => void;
  onOpenChat: (conversationId: string) => void;
  onOpenDocument: (documentId: string) => void;
  onOpenSubject: (subjectId: string) => void;
  onOpenLibrary: () => void;
  onOpenPracticeTab: () => void;
  onOpenFocus: () => void;
  onPractice: (subjectId: string, mode: "due" | "all") => void;
  onChange: (next: StudyData | ((data: StudyData) => StudyData)) => StudyData;
  onNotice: (text: string, tone?: "ok" | "warn") => void;
}) {
  const menu = useStudyMenu();
  const deps: StudyMenuDeps = {
    data,
    menu,
    onChange,
    onNotice,
    openSubject: onOpenSubject,
    openDocument: onOpenDocument,
    openConversation: onOpenChat,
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
  const timerRunning = data.timer.startedAt !== null;
  const now = useStudyNow(timerRunning);
  const stats = studyStats(data, now);
  const cards = cardStats(data, now);
  const timerElapsed = elapsedSeconds(data.timer, now);
  const hour = new Date(now).getHours();
  const greeting = hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";

  const subjectName = (id: string | null) => data.subjects.find((subject) => subject.id === id)?.name ?? "";
  const chats = [...data.conversations].sort((a, b) => b.updatedAt - a.updatedAt);
  const latestChat = chats.find((chat) => chat.messages.length > 0) ?? null;

  // Recent documents put this session's opened files first, then newest imports.
  const orderedDocs: StudyDocument[] = [];
  for (const id of [...openTabs].reverse()) {
    const doc = data.documents.find((item) => item.id === id);
    if (doc && !orderedDocs.includes(doc)) orderedDocs.push(doc);
  }
  for (const doc of [...data.documents].sort((a, b) => b.addedAt - a.addedAt)) {
    if (!orderedDocs.includes(doc)) orderedDocs.push(doc);
  }
  const latestDoc = orderedDocs[0] ?? null;
  const recentDocs = orderedDocs.slice(0, 4);

  const firstDueSubject = data.subjects.find((subject) => (cards.perSubject[subject.id]?.due ?? 0) > 0) ?? null;
  const timerSubject = subjectName(data.timer.subjectId);

  return (
    <div class="study-m-scroll study-m-home">
      <header class="study-m-greeting">
        <p class="study-m-eyebrow">STUDY HOME</p>
        <h1>{greeting}</h1>
        <p class="study-m-lede">
          {stats.subjectCount === 0
            ? "Build your study space: add a subject, bring in a document, and ask your first question."
            : "Pick up where you left off, or start the next useful step."}
        </p>
      </header>

      <section class="study-m-card study-m-continue" aria-labelledby="study-m-continue-title">
        <div class="study-m-section-head">
          <h2 id="study-m-continue-title">Continue learning</h2>
        </div>
        {timerElapsed > 0 ? (
          <>
            <div class="study-m-continue-main">
              <span class="study-m-kicker">{timerRunning ? "FOCUS SESSION RUNNING" : "FOCUS SESSION PAUSED"}</span>
              <h3>{timerSubject || "Focus session"}</h3>
              <p class="study-m-clock-inline" role="timer" aria-live="off">{formatClock(timerElapsed)}</p>
            </div>
            <button class="study-m-primary study-m-wide" type="button" onClick={onOpenFocus}>
              <Icon name="clock" size={17} /> Open focus timer
            </button>
          </>
        ) : latestChat ? (
          <>
            <div class="study-m-continue-main">
              <span class="study-m-kicker">CONTINUE CHAT</span>
              <h3>{latestChat.title}</h3>
              <p class="study-m-muted-line">
                {subjectName(latestChat.subjectId) ? `${subjectName(latestChat.subjectId)} · ` : ""}
                {excerpt(latestChat.messages[latestChat.messages.length - 1]?.text ?? "")}
              </p>
            </div>
            <button class="study-m-primary study-m-wide" type="button" onClick={() => onOpenChat(latestChat.id)}>
              <Icon name="chat" size={17} /> Continue chat
            </button>
          </>
        ) : latestDoc ? (
          <>
            <div class="study-m-continue-main">
              <span class="study-m-kicker">CONTINUE READING</span>
              <h3>{latestDoc.title}</h3>
              <p class="study-m-muted-line">
                {subjectName(latestDoc.subjectId) || "Study material"} ·{" "}
                {latestDoc.kind === "pdf" ? "PDF" : "Text material"}
              </p>
            </div>
            <button class="study-m-primary study-m-wide" type="button" onClick={() => onOpenDocument(latestDoc.id)}>
              <Icon name="file" size={17} /> Open document
            </button>
          </>
        ) : (
          <>
            <div class="study-m-continue-main">
              <span class="study-m-kicker">FIRST STEPS</span>
              <h3>Start your study space</h3>
              <p class="study-m-muted-line">
                {stats.subjectCount === 0
                  ? "Create a subject in Library, then import a PDF or paste your notes."
                  : "Add material in Library to start reading and asking questions."}
              </p>
            </div>
            <div class="study-m-inline-actions">
              <button class="study-m-primary" type="button" onClick={onOpenLibrary}>
                <Icon name="folder" size={17} /> Open Library
              </button>
              <button class="study-m-secondary" type="button" onClick={onNewChat}>
                <Icon name="chat" size={17} /> New chat
              </button>
            </div>
          </>
        )}
      </section>

      <section class="study-m-quick" aria-label="Quick actions">
        <button type="button" class="study-m-quick-item" onClick={onNewChat}>
          <span class="study-m-quick-icon" aria-hidden="true"><Icon name="chat" size={20} /></span>
          <span><b>New chat</b><small>Ask a question</small></span>
        </button>
        <button type="button" class="study-m-quick-item" onClick={onOpenLibrary}>
          <span class="study-m-quick-icon" aria-hidden="true"><Icon name="folder" size={20} /></span>
          <span><b>Import material</b><small>PDF or notes</small></span>
        </button>
        <button type="button" class="study-m-quick-item" onClick={onOpenPracticeTab}>
          <span class="study-m-quick-icon" aria-hidden="true"><Icon name="layers" size={20} /></span>
          <span><b>Practice</b><small>{cards.due > 0 ? `${cards.due} due` : "Cards and review"}</small></span>
        </button>
        <button type="button" class="study-m-quick-item" onClick={onOpenFocus}>
          <span class="study-m-quick-icon" aria-hidden="true"><Icon name="clock" size={20} /></span>
          <span><b>Focus timer</b><small>{timerRunning ? formatClock(timerElapsed) : "Start a session"}</small></span>
        </button>
      </section>

      <section class="study-m-card study-m-progress" aria-labelledby="study-m-progress-title">
        <div class="study-m-section-head">
          <h2 id="study-m-progress-title">Revision activity</h2>
          <button class="study-m-link" type="button" onClick={onOpenPracticeTab}>Practice</button>
        </div>
        <div class="study-m-progress-grid">
          <div class="study-m-stat">
            <span class="study-m-stat-value">{cards.due}</span>
            <span class="study-m-stat-label">Due cards</span>
          </div>
          <div class="study-m-stat">
            <span class="study-m-stat-value">{formatStudyDuration(stats.weekSeconds)}</span>
            <span class="study-m-stat-label">Last 7 days</span>
          </div>
          <div class="study-m-stat">
            <span class="study-m-stat-value">{stats.weekSessions}</span>
            <span class="study-m-stat-label">Sessions this week</span>
          </div>
        </div>
        {firstDueSubject ? (
          <button class="study-m-secondary study-m-wide" type="button" onClick={() => onPractice(firstDueSubject.id, "due")}>
            Practice {cards.perSubject[firstDueSubject.id]?.due ?? 0} due in {firstDueSubject.name}
          </button>
        ) : cards.total > 0 ? (
          <p class="study-m-muted-line">No cards are due right now. Open Practice for an extra round.</p>
        ) : (
          <p class="study-m-muted-line">No cards yet. Open a subject in Library to add flashcards or questions.</p>
        )}
      </section>

      <section class="study-m-section" aria-labelledby="study-m-subjects-title">
        <div class="study-m-section-head">
          <h2 id="study-m-subjects-title">Subjects</h2>
          <button class="study-m-link" type="button" onClick={onOpenLibrary}>Manage</button>
        </div>
        {data.subjects.length === 0 ? (
          <div class="study-m-empty">
            <p>No subjects yet. Create one to group your documents and cards.</p>
            <button class="study-m-primary" type="button" onClick={onOpenLibrary}>Add a subject</button>
          </div>
        ) : (
          <div class="study-m-subjects" role="list">
            {data.subjects.slice(0, 8).map((subject) => {
              const subjectDocs = data.documents.filter((doc) => doc.subjectId === subject.id).length;
              const totals = cards.perSubject[subject.id] ?? { total: 0, due: 0 };
              const actions = subjectMenuActions(deps, subject);
              const menuKey = `mhome:subject:${subject.id}`;
              return (
                <div
                  key={subject.id}
                  role="listitem"
                  class="study-m-row-wrap study-m-subject-wrap"
                  onContextMenu={(event: any) => openContext(event, menuKey, subject.name, actions)}
                  onKeyDown={(event: any) => onRowKey(event, menuKey, subject.name, actions)}
                >
                  <button
                    type="button"
                    class="study-m-subject study-m-row"
                    style={`--study-subject:${subject.color}`}
                    onClick={() => onOpenSubject(subject.id)}
                  >
                    <span class="study-m-subject-dot" aria-hidden="true" />
                    <b>{subject.name}</b>
                    <small>
                      {subjectDocs === 1 ? "1 material" : `${subjectDocs} materials`}
                      {totals.due > 0 ? ` · ${totals.due} due` : totals.total > 0 ? ` · ${totals.total} cards` : ""}
                    </small>
                  </button>
                  <StudyMenuTrigger
                    menuKey={menuKey}
                    label={subject.name}
                    getRequest={() => ({ title: subject.name, actions })}
                  />
                </div>
              );
            })}
          </div>
        )}
      </section>

      <section class="study-m-section" aria-labelledby="study-m-chats-title">
        <div class="study-m-section-head">
          <h2 id="study-m-chats-title">Recent chats</h2>
        </div>
        {chats.length === 0 ? (
          <div class="study-m-empty">
            <p>No conversations yet. Ask about a document or any study question.</p>
            <button class="study-m-secondary" type="button" onClick={onNewChat}>
              <Icon name="chat" size={16} /> Start a chat
            </button>
          </div>
        ) : (
          <ul class="study-m-list">
            {chats.slice(0, 3).map((chat) => {
              const last = chat.messages[chat.messages.length - 1];
              const actions = conversationMenuActions(deps, chat);
              const menuKey = `mhome:chat:${chat.id}`;
              return (
                <li
                  key={chat.id}
                  class="study-m-row-wrap"
                  onContextMenu={(event: any) => openContext(event, menuKey, chat.title, actions)}
                  onKeyDown={(event: any) => onRowKey(event, menuKey, chat.title, actions)}
                >
                  <button class="study-m-row" type="button" onClick={() => onOpenChat(chat.id)}>
                    <span class="study-m-row-icon" aria-hidden="true"><Icon name="chat" size={18} /></span>
                    <span class="study-m-row-main">
                      <b>{chat.title}</b>
                      <small>
                        {subjectName(chat.subjectId) ? `${subjectName(chat.subjectId)} · ` : ""}
                        {chat.messages.length === 1 ? "1 message" : `${chat.messages.length} messages`} ·{" "}
                        {formatDate(chat.updatedAt)}
                      </small>
                      {last ? <span class="study-m-row-preview">{excerpt(last.text, 90)}</span> : null}
                    </span>
                    <Icon name="chevron-right" size={16} />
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
      </section>

      <section class="study-m-section" aria-labelledby="study-m-docs-title">
        <div class="study-m-section-head">
          <h2 id="study-m-docs-title">Recent documents</h2>
          <button class="study-m-link" type="button" onClick={onOpenLibrary}>Library</button>
        </div>
        {recentDocs.length === 0 ? (
          <div class="study-m-empty">
            <p>No documents yet. Import a PDF or paste notes into a subject.</p>
            <button class="study-m-secondary" type="button" onClick={onOpenLibrary}>
              <Icon name="folder" size={16} /> Import material
            </button>
          </div>
        ) : (
          <ul class="study-m-list">
            {recentDocs.map((doc) => {
              const actions = documentMenuActions(deps, doc);
              const menuKey = `mhome:document:${doc.id}`;
              return (
                <li
                  key={doc.id}
                  class="study-m-row-wrap"
                  onContextMenu={(event: any) => openContext(event, menuKey, doc.title, actions)}
                  onKeyDown={(event: any) => onRowKey(event, menuKey, doc.title, actions)}
                >
                  <button class="study-m-row" type="button" onClick={() => onOpenDocument(doc.id)}>
                    <span class="study-m-row-icon" aria-hidden="true"><Icon name="file" size={18} /></span>
                    <span class="study-m-row-main">
                      <b>{doc.title}</b>
                      <small>
                        {subjectName(doc.subjectId) || "Study material"} ·{" "}
                        {doc.kind === "pdf" ? `PDF${doc.pages > 0 ? ` · ${doc.pages} pages` : ""}` : "Text"} ·{" "}
                        {formatDate(doc.addedAt)}
                      </small>
                    </span>
                    <Icon name="chevron-right" size={16} />
                  </button>
                  <StudyMenuTrigger
                    menuKey={menuKey}
                    label={doc.title}
                    getRequest={() => ({ title: doc.title, actions })}
                  />
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}

export default StudyMobileHome;
