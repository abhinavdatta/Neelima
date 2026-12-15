import { useEffect, useState } from "preact/hooks";
import {
  MAX_CARD_BOX,
  MIN_SESSION_SECONDS,
  elapsedSeconds,
  finishTimer,
  formatClock,
  formatStudyDuration,
  gradeCard,
  practiceQueue,
} from "./studyData";
import type { StudyCard, StudyCardGrade, StudyData, StudySubject } from "./studyData";

/** One practice round over a subject's cards.
 *
 * The queue is a list of card ids taken once at mount, so grading does not
 * reshuffle the card the person is looking at. "Again" sends the card to the
 * end of the queue and moves it back to box 0, so it comes round once more.
 *
 * The round never touches the timer. StudyMode starts a review timer before it
 * opens a round, so a round cannot start timing on its own, and a round with no
 * card has no session to save. */
export function PracticeLoop({
  data,
  subject,
  includeFuture,
  onChange,
  onExit,
  onNotice,
}: {
  data: StudyData;
  subject: StudySubject;
  /** Take cards that are not due yet (a deliberate extra round). */
  includeFuture: boolean;
  /** The Study surface's write path, so this round never holds a second copy. */
  onChange: (next: StudyData | ((data: StudyData) => StudyData)) => void;
  onExit: () => void;
  onNotice: (text: string, tone?: "ok" | "warn") => void;
}) {
  const [initial] = useState(() =>
    practiceQueue(data, { subjectId: subject.id, includeFuture }, Date.now()),
  );
  const [queue, setQueue] = useState<string[]>(() => initial.map((card) => card.id));
  const [reviewed, setReviewed] = useState(0);
  const [repeats, setRepeats] = useState(0);
  const [revealed, setRevealed] = useState(false);
  const [answer, setAnswer] = useState("");
  const [saved, setSaved] = useState(false);
  const [now, setNow] = useState(() => Date.now());

  const total = initial.length;
  const currentId = queue[0] ?? null;
  const current: StudyCard | null = currentId
    ? data.cards.find((card) => card.id === currentId) ?? null
    : null;
  const finished = queue.length === 0 && reviewed > 0;
  const empty = queue.length === 0 && !finished;
  const timer = data.timer;
  const running = timer.startedAt !== null;
  const clockOwner = timer.subjectId === subject.id || (timer.subjectId === null && timer.accumulatedSeconds === 0);
  const elapsed = elapsedSeconds(timer, now);

  useEffect(() => {
    if (!running) return;
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [running]);

  const grade = (value: StudyCardGrade) => {
    if (!current) return;
    onChange((currentData) => gradeCard(currentData, current.id, value, Date.now()));
    setQueue((ids) => {
      const rest = ids.slice(1);
      return value === "again" && ids[0] ? [...rest, ids[0]] : rest;
    });
    setReviewed((count) => count + 1);
    if (value === "again") setRepeats((count) => count + 1);
    setRevealed(false);
    setAnswer("");
  };

  const saveSession = () => {
    const savedSession = finishTimer(data, `Practice: ${reviewed} reviews, ${repeats} repeated.`, Date.now());
    onChange(savedSession.data);
    if (!savedSession.ok) {
      onNotice(savedSession.error ?? "The session could not be saved.", "warn");
      return;
    }
    setSaved(true);
    onNotice(`Saved ${formatStudyDuration(savedSession.value?.seconds ?? 0)} of practice time.`);
  };

  return (
    <div class="study-practice" style={`--study-subject:${subject.color}`}>
      <button class="study-back" type="button" onClick={onExit}>← {subject.name}</button>
      <p class="mode-eyebrow">PRACTICE</p>
      <div class="study-practice-head">
        <h1 id="study-mode-title">{empty ? "Nothing to practise" : finished ? "Round finished" : "Practice"}</h1>
        {running && clockOwner && !empty ? (
          <span class="study-timer-clock running" role="timer" aria-live="off">
            {formatClock(elapsed)}
          </span>
        ) : null}
      </div>

      {queue.length > 0 && current ? (
        <>
          <p class="study-practice-progress" role="status">
            <span>Card {Math.min(reviewed + 1, total)} of {total}</span>
            <span>·</span>
            <span>{repeats === 1 ? "1 to repeat" : `${repeats} to repeat`}</span>
          </p>

          <div class="study-practice-card">
            <p class="study-practice-kind">
              {current.kind === "question" ? "Question · type your answer" : "Flashcard"} · box{" "}
              {current.box + 1} of {MAX_CARD_BOX + 1}
            </p>
            <p class="study-practice-prompt">{current.front}</p>

            {!revealed ? (
              current.kind === "question" ? (
                <>
                  <label class="study-field">
                    <span>Your answer</span>
                    <textarea
                      rows={4}
                      value={answer}
                      placeholder="Write what you remember, then check it."
                      onInput={(event: any) => setAnswer(event.currentTarget.value)}
                    />
                  </label>
                  <div class="study-practice-grades">
                    <button class="study-primary" type="button" onClick={() => setRevealed(true)}>
                      Check answer
                    </button>
                  </div>
                </>
              ) : (
                <div class="study-practice-grades">
                  <button class="study-primary" type="button" onClick={() => setRevealed(true)}>
                    Show answer
                  </button>
                </div>
              )
            ) : (
              <>
                {current.kind === "question" && answer.trim() ? (
                  <p class="study-practice-answer study-practice-mine">
                    <b>Your answer</b>
                    {answer.trim()}
                  </p>
                ) : null}
                <p class="study-practice-answer">
                  <b>Answer</b>
                  {current.back}
                </p>
                <div class="study-practice-grades">
                  <button class="ghost" type="button" title="Come back to this card in this round" onClick={() => grade("again")}>
                    Again
                  </button>
                  <button class="study-primary" type="button" title="Move the card one stage ahead" onClick={() => grade("good")}>
                    Good
                  </button>
                  <button class="ghost" type="button" title="Move the card two stages ahead" onClick={() => grade("easy")}>
                    Easy
                  </button>
                </div>
              </>
            )}
          </div>
        </>
      ) : empty ? (
        <div class="study-card study-practice-done" role="status">
          <h2>Nothing to practise</h2>
          <p class="study-lede">
            {total === 0
              ? "This round has no cards. Add a card on the subject page, then start a round."
              : "The cards in this round are gone. Go back to the subject and check them."}
          </p>
          <div class="study-practice-grades">
            <button class="ghost" type="button" onClick={onExit}>Back to {subject.name}</button>
          </div>
        </div>
      ) : (
        <div class="study-card study-practice-done" role="status">
          <h2>Round finished</h2>
          <p class="study-lede">
            You reviewed {reviewed === 1 ? "1 card" : `${reviewed} cards`}
            {repeats > 0 ? `, with ${repeats} sent back for another look.` : "."}
            {" "}Cards you marked Good or Easy come back later, not in the next round.
          </p>
          <div class="study-practice-grades">
            {saved ? null : (
              <button
                class="study-primary"
                type="button"
                disabled={!clockOwner || elapsed < MIN_SESSION_SECONDS}
                onClick={saveSession}
              >
                Save review session
              </button>
            )}
            <button class="ghost" type="button" onClick={onExit}>Back to {subject.name}</button>
          </div>
          <p class="dim">
            {saved
              ? "Saved to your study history."
              : !clockOwner
                ? "Your timer is running for another subject, so this round is not saved as a session."
                : elapsed < MIN_SESSION_SECONDS
                  ? "Sessions shorter than 30 seconds are not saved."
                  : "This saves the running timer as a review session."}
          </p>
        </div>
      )}
    </div>
  );
}

export default PracticeLoop;
