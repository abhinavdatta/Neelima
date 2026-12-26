import { useEffect, useState } from "preact/hooks";
import { onTick } from "../tick";
import {
  MIN_SESSION_SECONDS,
  cardStats,
  elapsedSeconds,
  finishTimer,
  formatStudyDuration,
  pauseTimer,
  resetTimer,
  resumeTimer,
  setTimerTarget,
  startTimer,
  studyStats,
  timerRemaining,
} from "./studyData";
import type { StudyData, StudyKind } from "./studyData";
import { StudyStopwatch } from "./Stopwatch";
import { TimerLengthField } from "./TimerLengthField";
import { isActivatableTarget, isTypingTarget } from "./keyboard";
import { StudyMenuTrigger, useStudyMenu } from "./StudyContextMenu";
import type { StudyMenuAction } from "./StudyContextMenu";
import { sessionMenuActions, subjectMenuActions } from "./studyMenu";
import type { StudyMenuDeps } from "./studyMenu";

const formatDate = (timestamp: number) => new Date(timestamp).toLocaleDateString();

/** Study Home: statistics, the focus timer and recent sessions. It is a
 *  secondary destination next to the conversation, not the default surface. */
export function StudyHome({
  data,
  onChange,
  onNotice,
  onOpenSubject,
  onOpenLibrary,
}: {
  data: StudyData;
  onChange: (next: StudyData | ((data: StudyData) => StudyData)) => StudyData;
  onNotice: (text: string, tone?: "ok" | "warn") => void;
  onOpenSubject: (subjectId: string) => void;
  onOpenLibrary: () => void;
}) {
  const [now, setNow] = useState(() => Date.now());
  const [notes, setNotes] = useState("");
  const [timerSubject, setTimerSubject] = useState(data.timer.subjectId ?? "");
  const [timerKind, setTimerKind] = useState<StudyKind>(data.timer.kind);
  const menu = useStudyMenu();
  const deps: StudyMenuDeps = {
    data,
    menu,
    onChange,
    onNotice,
    openSubject: onOpenSubject,
    openDocument: () => undefined,
    openConversation: () => undefined,
    openPractice: () => undefined,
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

  const timer = data.timer;
  const running = timer.startedAt !== null;
  const elapsed = elapsedSeconds(timer, now);
  const remaining = timerRemaining(timer, now);
  const countdownDone = timer.targetSeconds > 0 && elapsed >= timer.targetSeconds;
  const stats = studyStats(data, now);
  const cards = cardStats(data, now);

  useEffect(() => {
    if (!running) return;
    // Shared 1 s tick (ui/src/tick.ts): one interval serves every clock
    // surface and pauses while the window is hidden.
    return onTick((now) => setNow(now));
  }, [running]);

  const beginTimer = () => {
    onChange(startTimer(data, timerSubject || null, timerKind, Date.now()));
    setNow(Date.now());
  };

  const stopAndSave = () => {
    const saved = finishTimer(data, notes, Date.now());
    onChange(saved.data);
    if (!saved.ok) {
      onNotice(saved.error ?? "The session could not be saved.", "warn");
      return;
    }
    setNotes("");
    onNotice(`Saved ${formatStudyDuration(saved.value?.seconds ?? 0)} of study time.`);
  };

  // Stopwatch keyboard controls, scoped to the timer card so typing in the
  // notes field and normal button activation are never hijacked.
  const toggleTimer = () => {
    if (running) onChange(pauseTimer(data, Date.now()));
    else if (elapsed > 0 && !countdownDone) onChange(resumeTimer(data, Date.now()));
    else beginTimer();
    setNow(Date.now());
  };
  const onTimerCardKey = (event: any) => {
    if (event.ctrlKey || event.altKey || event.metaKey) return;
    if (isTypingTarget(event.target) || isActivatableTarget(event.target)) return;
    if (event.key === " " || event.key === "Spacebar") {
      event.preventDefault();
      toggleTimer();
    } else if (event.key === "d" || event.key === "D") {
      if (elapsed > 0) { event.preventDefault(); onChange(resetTimer(data)); }
    } else if (event.key === "s" || event.key === "S") {
      if (elapsed >= MIN_SESSION_SECONDS) { event.preventDefault(); stopAndSave(); }
    }
  };

  return (
    <div class="study-scroll">
      <div class="study-shell study-home">
        <p class="mode-eyebrow">STUDY HOME</p>
        <h1 id="study-mode-title">Your study space</h1>
        <p class="study-lede">
          Ask questions in the conversation, keep material in the Library, and record the time you study here.
          Everything stays on this computer and is separate from your Coding workspace.
        </p>

        <div class="study-stats">
          <div class="study-stat">
            <span class="study-stat-value">{stats.subjectCount}</span>
            <span class="study-stat-label">Subjects</span>
          </div>
          <div class="study-stat">
            <span class="study-stat-value">{stats.documentCount}</span>
            <span class="study-stat-label">Materials</span>
          </div>
          <div class="study-stat">
            <span class="study-stat-value">{formatStudyDuration(stats.weekSeconds)}</span>
            <span class="study-stat-label">Last 7 days</span>
          </div>
          <div class="study-stat">
            <span class="study-stat-value">{formatStudyDuration(stats.totalSeconds)}</span>
            <span class="study-stat-label">All study time</span>
          </div>
        </div>

        <section
          class="study-card study-timer-card"
          aria-labelledby="study-timer-title"
          tabIndex={0}
          onKeyDown={onTimerCardKey}
        >
          <div class="study-card-head">
            <div>
              <h2 id="study-timer-title">Focus timer</h2>
              <p>Set a timer length to count down, or leave 00:00 to count up. Leaving Study Mode pauses it, and nothing is saved until you stop.</p>
            </div>
            <StudyStopwatch
              seconds={remaining ?? elapsed}
              running={running}
              size={104}
              label={remaining !== null ? "Focus timer countdown" : "Focus timer"}
              totalSeconds={remaining !== null ? timer.targetSeconds : undefined}
            />
          </div>
          <p class="study-kbd-hint" aria-hidden="true">
            <kbd>Space</kbd> start / pause / resume · <kbd>D</kbd> discard · <kbd>S</kbd> save
          </p>
          <div class="study-timer-controls">
            <label class="study-field">
              <span>Subject</span>
              <select
                value={timerSubject}
                disabled={running}
                onChange={(event: any) => setTimerSubject(event.currentTarget.value)}
              >
                <option value="">No subject</option>
                {data.subjects.map((subject) => (
                  <option key={subject.id} value={subject.id}>{subject.name}</option>
                ))}
              </select>
            </label>
            <label class="study-field">
              <span>Session type</span>
              <select
                value={timerKind}
                disabled={running}
                onChange={(event: any) => setTimerKind(event.currentTarget.value as StudyKind)}
              >
                <option value="focus">Focus</option>
                <option value="review">Review</option>
              </select>
            </label>
            <TimerLengthField
              value={timer.targetSeconds}
              disabled={running}
              onChange={(seconds) => {
                onChange((current) => setTimerTarget(current, seconds));
                setNow(Date.now());
              }}
            />
            {running ? (
              <button class="study-primary" type="button" onClick={() => onChange(pauseTimer(data, Date.now()))}>Pause</button>
            ) : (
              <button
                class="study-primary"
                type="button"
                onClick={elapsed > 0 && !countdownDone ? () => onChange(resumeTimer(data, Date.now())) : beginTimer}
              >
                {elapsed > 0 ? (countdownDone ? "Start again" : "Resume") : "Start"}
              </button>
            )}
            <button class="ghost" type="button" disabled={elapsed === 0} onClick={() => onChange(resetTimer(data))}>
              Discard
            </button>
          </div>
          <label class="study-field study-notes">
            <span>Session notes</span>
            <textarea
              rows={3}
              value={notes}
              placeholder="What did you cover? Add a page, a problem set, or what to revisit."
              onInput={(event: any) => setNotes(event.currentTarget.value)}
            />
          </label>
          <div class="study-timer-footer">
            <button class="study-primary" type="button" disabled={elapsed < MIN_SESSION_SECONDS} onClick={stopAndSave}>
              {`Save session (${formatStudyDuration(elapsed)})`}
            </button>
            <span class="dim">Sessions shorter than 30 seconds are not saved.</span>
          </div>
        </section>

        <section class="study-section" aria-labelledby="study-subjects-title">
          <div class="study-section-head">
            <h2 id="study-subjects-title">Subjects</h2>
            <button class="ghost" type="button" onClick={onOpenLibrary}>Manage in Library</button>
          </div>
          {data.subjects.length === 0 ? (
            <p class="study-empty">
              No subjects yet. <button type="button" class="study-link" onClick={onOpenLibrary}>Add one in Library</button>, then import your notes or a textbook chapter.
            </p>
          ) : (
            <div class="study-subjects">
              {data.subjects.map((subject) => {
                const documents = data.documents.filter((document) => document.subjectId === subject.id).length;
                const subjectCardCount = cards.perSubject[subject.id]?.total ?? 0;
                const studied = stats.subjectTotals[subject.id] ?? 0;
                const actions = subjectMenuActions(deps, subject);
                return (
                  <article class="study-subject study-menu-row" key={subject.id} style={`--study-subject:${subject.color}`}>
                    <div
                      class="study-subject-head"
                      onContextMenu={(event: any) => openContext(event, `home:subject:${subject.id}`, subject.name, actions)}
                      onKeyDown={(event: any) => onRowKey(event, `home:subject:${subject.id}`, subject.name, actions)}
                    >
                      <span class="study-subject-dot" aria-hidden="true" />
                      <h3 class="study-subject-name">{subject.name}</h3>
                      <StudyMenuTrigger
                        menuKey={`home:subject:${subject.id}`}
                        label={subject.name}
                        getRequest={() => ({ title: subject.name, actions })}
                      />
                    </div>
                    <p class="study-subject-meta">
                      {documents === 1 ? "1 material" : `${documents} materials`} ·{" "}
                      {subjectCardCount === 1 ? "1 card" : `${subjectCardCount} cards`} ·{" "}
                      {formatStudyDuration(studied)} studied
                    </p>
                    <div class="study-subject-actions">
                      <button class="ghost" type="button" onClick={() => onOpenSubject(subject.id)}>Open in Library</button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>

        <section class="study-section" aria-labelledby="study-recent-title">
          <div class="study-section-head">
            <h2 id="study-recent-title">Recent sessions</h2>
            <span class="dim">{stats.weekSessions} this week</span>
          </div>
          {data.sessions.length === 0 ? (
            <p class="study-empty">No sessions yet. Start the focus timer above.</p>
          ) : (
            <ul class="study-sessions">
              {data.sessions.slice(0, 6).map((session) => {
                const subject = data.subjects.find((item) => item.id === session.subjectId);
                const actions = sessionMenuActions(deps, session);
                return (
                  <li
                    class="study-session study-menu-row"
                    key={session.id}
                    onContextMenu={(event: any) => openContext(event, `home:session:${session.id}`, "Study session", actions)}
                    onKeyDown={(event: any) => onRowKey(event, `home:session:${session.id}`, "Study session", actions)}
                  >
                    <div class="study-session-main">
                      <b>{subject?.name ?? "General study"}</b>
                      <span class="dim">
                        {session.kind === "review" ? "Review" : "Focus"} · {formatDate(session.endedAt)}
                      </span>
                      {session.notes ? <p>{session.notes}</p> : null}
                    </div>
                    <span class="study-session-time">{formatStudyDuration(session.seconds)}</span>
                    <StudyMenuTrigger
                      menuKey={`home:session:${session.id}`}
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
    </div>
  );
}

export default StudyHome;
