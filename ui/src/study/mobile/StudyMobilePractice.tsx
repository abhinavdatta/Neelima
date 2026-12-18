import { Icon } from "../../components/Icon";
import { cardStats, formatStudyDuration, studyStats } from "../studyData";
import type { StudyData } from "../studyData";
import { StudyMenuTrigger, useStudyMenu } from "../StudyContextMenu";
import type { StudyMenuAction } from "../StudyContextMenu";
import { deckMenuActions, sessionMenuActions } from "../studyMenu";
import type { StudyMenuDeps } from "../studyMenu";

/** Practice destination: the existing cards, rounds, sessions and focus timer
 *  organized for touch. Quizzes and AI grading are not shown because they do
 *  not exist in Study Mode yet. */
export function StudyMobilePractice({
  data,
  onPractice,
  onOpenSubject,
  onOpenLibrary,
  onOpenFocus,
  onChange,
  onNotice,
}: {
  data: StudyData;
  onPractice: (subjectId: string, mode: "due" | "all") => void;
  onOpenSubject: (subjectId: string) => void;
  onOpenLibrary: () => void;
  onOpenFocus: () => void;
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
    openDocument: () => undefined,
    openConversation: () => undefined,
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
  const now = Date.now();
  const stats = studyStats(data, now);
  const cards = cardStats(data, now);
  const subjectsWithCards = data.subjects.filter((subject) => (cards.perSubject[subject.id]?.total ?? 0) > 0);
  const emptySubjects = data.subjects.filter((subject) => (cards.perSubject[subject.id]?.total ?? 0) === 0);
  const recentSessions = data.sessions.slice(0, 6);

  return (
    <div class="study-m-scroll study-m-practice">
      <header class="study-m-page-head">
        <div>
          <p class="study-m-eyebrow">REVISION</p>
          <h1>Practice</h1>
        </div>
      </header>
      <p class="study-m-lede">Flashcards, typed-answer questions and review sessions from your subjects.</p>

      <div class="study-m-progress-grid study-m-progress-grid-3">
        <div class="study-m-stat">
          <span class="study-m-stat-value">{cards.due}</span>
          <span class="study-m-stat-label">Due now</span>
        </div>
        <div class="study-m-stat">
          <span class="study-m-stat-value">{cards.total}</span>
          <span class="study-m-stat-label">Cards</span>
        </div>
        <div class="study-m-stat">
          <span class="study-m-stat-value">{formatStudyDuration(stats.weekSeconds)}</span>
          <span class="study-m-stat-label">Last 7 days</span>
        </div>
      </div>

      <section class="study-m-card study-m-practice-focus" aria-labelledby="study-m-practice-focus-title">
        <div class="study-m-section-head">
          <h2 id="study-m-practice-focus-title">Focus session</h2>
          <Icon name="clock" size={18} />
        </div>
        <p class="study-m-muted-line">
          Start a focus or review timer. Time is saved only when you finish a session of at least 30 seconds.
        </p>
        <button class="study-m-primary study-m-wide" type="button" onClick={onOpenFocus}>
          <Icon name="play" size={16} /> Open focus timer
        </button>
      </section>

      <section class="study-m-section" aria-labelledby="study-m-decks-title">
        <div class="study-m-section-head">
          <h2 id="study-m-decks-title">Flashcards and questions</h2>
          {data.subjects.length > 0 ? (
            <button class="study-m-link" type="button" onClick={onOpenLibrary}>Manage in Library</button>
          ) : null}
        </div>
        {data.subjects.length === 0 ? (
          <div class="study-m-empty">
            <p>No subjects yet. Add a subject in Library, then create cards to practice.</p>
            <button class="study-m-primary" type="button" onClick={onOpenLibrary}>Open Library</button>
          </div>
        ) : subjectsWithCards.length === 0 ? (
          <div class="study-m-empty">
            <p>No cards yet. Open a subject and add a flashcard or question card.</p>
            <button class="study-m-primary" type="button" onClick={onOpenLibrary}>Add cards in Library</button>
          </div>
        ) : (
          <ul class="study-m-deck-list">
            {subjectsWithCards.map((subject) => {
              const totals = cards.perSubject[subject.id] ?? { total: 0, due: 0 };
              const studied = stats.subjectTotals[subject.id] ?? 0;
              const actions = deckMenuActions(deps, subject);
              const menuKey = `mpractice:deck:${subject.id}`;
              return (
                <li
                  class="study-m-card study-m-deck study-menu-row"
                  key={subject.id}
                  style={`--study-subject:${subject.color}`}
                  onContextMenu={(event: any) => openContext(event, menuKey, subject.name, actions)}
                  onKeyDown={(event: any) => onRowKey(event, menuKey, subject.name, actions)}
                >
                  <div class="study-m-deck-head">
                    <span class="study-m-subject-dot" aria-hidden="true" />
                    <div>
                      <h3>{subject.name}</h3>
                      <p class="study-m-deck-meta">
                        {totals.due > 0 ? `${totals.due} due · ` : ""}
                        {totals.total === 1 ? "1 card" : `${totals.total} cards`}
                        {studied > 0 ? ` · ${formatStudyDuration(studied)} studied` : ""}
                      </p>
                    </div>
                    <StudyMenuTrigger
                      menuKey={menuKey}
                      label={`${subject.name} deck`}
                      getRequest={() => ({ title: subject.name, actions })}
                    />
                  </div>
                  <div class="study-m-deck-actions">
                    {totals.due > 0 ? (
                      <button class="study-m-primary" type="button" onClick={() => onPractice(subject.id, "due")}>
                        Practice {totals.due} due
                      </button>
                    ) : null}
                    <button class="study-m-secondary" type="button" onClick={() => onPractice(subject.id, "all")}>
                      Practice all
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
        {emptySubjects.length > 0 && subjectsWithCards.length > 0 ? (
          <div class="study-m-empty study-m-empty-compact">
            <p>
              {emptySubjects.length === 1 ? "1 subject has" : `${emptySubjects.length} subjects have`} no cards yet.
            </p>
            <div class="study-m-inline-actions">
              {emptySubjects.slice(0, 3).map((subject) => (
                <button key={subject.id} class="study-m-secondary" type="button" onClick={() => onOpenSubject(subject.id)}>
                  {subject.name}
                </button>
              ))}
            </div>
          </div>
        ) : null}
      </section>

      <section class="study-m-section" aria-labelledby="study-m-history-title">
        <div class="study-m-section-head">
          <h2 id="study-m-history-title">Recent sessions</h2>
          <span class="study-m-dim">{stats.weekSessions} this week</span>
        </div>
        {recentSessions.length === 0 ? (
          <div class="study-m-empty">
            <p>No sessions yet. Start the focus timer, or finish a practice round to save a review session.</p>
          </div>
        ) : (
          <ul class="study-m-session-list">
            {recentSessions.map((session) => {
              const subject = data.subjects.find((item) => item.id === session.subjectId);
              const actions = sessionMenuActions(deps, session);
              const menuKey = `mpractice:session:${session.id}`;
              return (
                <li
                  class="study-m-session study-menu-row"
                  key={session.id}
                  onContextMenu={(event: any) => openContext(event, menuKey, "Study session", actions)}
                  onKeyDown={(event: any) => onRowKey(event, menuKey, "Study session", actions)}
                >
                  <div class="study-m-session-main">
                    <b>{session.kind === "review" ? "Review" : "Focus"} · {subject?.name ?? "General study"}</b>
                    <small>{new Date(session.endedAt).toLocaleDateString()}</small>
                    {session.notes ? <p>{session.notes}</p> : null}
                  </div>
                  <span class="study-m-session-time">{formatStudyDuration(session.seconds)}</span>
                  <StudyMenuTrigger
                    menuKey={menuKey}
                    label="Study session"
                    getRequest={() => ({ title: "Study session", actions })}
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

export default StudyMobilePractice;
