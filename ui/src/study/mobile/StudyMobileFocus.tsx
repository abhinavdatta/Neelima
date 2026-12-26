import { useEffect, useState } from "preact/hooks";
import { Icon } from "../../components/Icon";
import {
  MIN_SESSION_SECONDS,
  elapsedSeconds,
  finishTimer,
  formatClock,
  formatStudyDuration,
  pauseTimer,
  resetTimer,
  resumeTimer,
  setTimerTarget,
  startTimer,
  timerRemaining,
} from "../studyData";
import type { StudyData, StudyKind } from "../studyData";
import { TimerLengthField } from "../TimerLengthField";
import { useStudyNow } from "./mobileHooks";

/** Mobile focus timer. The stored timer is the truth: elapsed time is always
 *  derived from its timestamps, so backgrounding or a locked screen does not
 *  freeze or inflate the session. The interval only refreshes the display. */
export function StudyMobileFocus({
  data,
  onChange,
  onNotice,
  onBack,
}: {
  data: StudyData;
  onChange: (next: StudyData | ((data: StudyData) => StudyData)) => StudyData;
  onNotice: (text: string, tone?: "ok" | "warn") => void;
  onBack: () => void;
}) {
  const timer = data.timer;
  const running = timer.startedAt !== null;
  const now = useStudyNow(running);
  const elapsed = elapsedSeconds(timer, now);
  const remaining = timerRemaining(timer, now);
  const countdownDone = timer.targetSeconds > 0 && elapsed >= timer.targetSeconds;
  const [notes, setNotes] = useState("");
  const [timerSubject, setTimerSubject] = useState(timer.subjectId ?? "");
  const [timerKind, setTimerKind] = useState<StudyKind>(timer.kind);
  const [savedText, setSavedText] = useState("");

  // A running timer started elsewhere (for example from Practice) chooses the
  // subject and kind; keep the disabled selects in step with it.
  useEffect(() => {
    if (running) {
      setTimerSubject(timer.subjectId ?? "");
      setTimerKind(timer.kind);
    }
  }, [running, timer.subjectId, timer.kind]);

  const begin = () => {
    setSavedText("");
    onChange(startTimer(data, timerSubject || null, timerKind, Date.now()));
  };
  const save = () => {
    const saved = finishTimer(data, notes, Date.now());
    onChange(saved.data);
    if (!saved.ok) {
      onNotice(saved.error ?? "The session could not be saved.", "warn");
      return;
    }
    const message = `Saved ${formatStudyDuration(saved.value?.seconds ?? 0)} of study time.`;
    setSavedText(message);
    setNotes("");
    onNotice(message);
  };

  return (
    <section class="study-m-focus" aria-label="Focus timer">
      <header class="study-m-sub-head">
        <button type="button" class="study-m-icon-btn" aria-label="Back" onClick={onBack}>
          <Icon name="arrow-left" size={20} />
        </button>
        <div class="study-m-chat-head-main">
          <h1>Focus timer</h1>
          <p class="study-m-chat-context">Your session keeps accurate time in the background.</p>
        </div>
      </header>

      <div class="study-m-scroll study-m-focus-body">
        {savedText ? (
          <p class="study-m-saved" role="status"><Icon name="check" size={17} /> {savedText}</p>
        ) : null}

        <div class={`study-m-timer${running ? " running" : ""}`}>
          <span class="study-m-timer-status" role="status">
            {running ? "Focusing now" : elapsed > 0 ? "Paused" : "Ready to start"}
          </span>
          <div class="study-m-timer-clock" role="timer" aria-live="off">{formatClock(remaining ?? elapsed)}</div>
          <span class="study-m-timer-kind">{timerKind === "review" ? "Review session" : "Focus session"}</span>
        </div>

        <div class="study-m-card study-m-timer-card">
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
            onChange={(seconds) => onChange((current) => setTimerTarget(current, seconds))}
          />

          <div class="study-m-timer-actions">
            {running ? (
              <button class="study-m-primary" type="button" onClick={() => onChange(pauseTimer(data, Date.now()))}>
                Pause
              </button>
            ) : (
              <button
                class="study-m-primary"
                type="button"
                onClick={elapsed > 0 && !countdownDone ? () => onChange(resumeTimer(data, Date.now())) : begin}
              >
                {elapsed > 0 ? (countdownDone ? "Start again" : "Resume") : "Start"}
              </button>
            )}
            <button
              class="study-m-secondary"
              type="button"
              disabled={elapsed === 0 && !running}
              onClick={() => {
                setSavedText("");
                onChange(resetTimer(data));
              }}
            >
              Reset
            </button>
          </div>
          <p class="study-m-dim">Set a timer length to count down. At zero the timer pauses and the timer sound plays. Leaving the app or locking the screen does not stop the timer. Discard with Reset to clear unsaved time.</p>
        </div>

        <div class="study-m-card study-m-timer-card">
          <label class="study-field">
            <span>Session notes</span>
            <textarea
              rows={3}
              value={notes}
              placeholder="What did you cover? Add a page, a problem set, or what to revisit."
              onInput={(event: any) => setNotes(event.currentTarget.value)}
            />
          </label>
          <button
            class="study-m-primary study-m-wide"
            type="button"
            disabled={elapsed < MIN_SESSION_SECONDS}
            onClick={save}
          >
            <Icon name="save" size={17} /> {`Save session (${formatStudyDuration(elapsed)})`}
          </button>
          <p class="study-m-dim">Sessions shorter than 30 seconds are not saved.</p>
        </div>
      </div>
    </section>
  );
}

export default StudyMobileFocus;
