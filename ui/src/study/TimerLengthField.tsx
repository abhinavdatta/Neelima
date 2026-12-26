import { MAX_SESSION_SECONDS } from "./studyData";

/** Optional countdown length for the Study timer. 00:00 keeps the timer as a
 *  count-up stopwatch; any other value makes it count down to zero. */
export function TimerLengthField({
  value,
  disabled = false,
  onChange,
}: {
  value: number;
  disabled?: boolean;
  onChange: (seconds: number) => void;
}) {
  const safeValue = Math.min(MAX_SESSION_SECONDS, Math.max(0, Math.round(value) || 0));
  const minutes = Math.floor(safeValue / 60);
  const seconds = safeValue % 60;
  const maxMinutes = Math.floor(MAX_SESSION_SECONDS / 60);
  const commit = (nextMinutes: number, nextSeconds: number) => {
    const mins = Number.isFinite(nextMinutes) ? Math.min(maxMinutes, Math.max(0, Math.round(nextMinutes))) : 0;
    const secs = Number.isFinite(nextSeconds) ? Math.min(59, Math.max(0, Math.round(nextSeconds))) : 0;
    onChange(mins * 60 + secs);
  };

  return (
    <div class="study-field study-timer-length">
      <span>Timer length</span>
      <div class="study-timer-length-inputs">
        <label>
          <input
            type="number"
            min={0}
            max={maxMinutes}
            step={1}
            value={minutes}
            disabled={disabled}
            aria-label="Timer minutes"
            onInput={(event: any) => commit(Number(event.currentTarget.value), seconds)}
          />
          <span>min</span>
        </label>
        <label>
          <input
            type="number"
            min={0}
            max={59}
            step={1}
            value={seconds}
            disabled={disabled}
            aria-label="Timer seconds"
            onInput={(event: any) => commit(minutes, Number(event.currentTarget.value))}
          />
          <span>sec</span>
        </label>
      </div>
    </div>
  );
}

export default TimerLengthField;
