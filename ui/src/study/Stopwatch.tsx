// Stopwatch-style readout for the Study focus timer. A ring face with tick
// marks, a discrete second-hand sweep and the elapsed time in tabular digits
// inside the dial — it reads as a stopwatch, not a bare text counter.
//
// The face is fully state-driven: it re-renders once per shared tick
// (ui/src/tick.ts) while running and not at all while paused. There is no CSS
// animation loop, so a paused or hidden timer costs nothing on the GPU — the
// same idle-memory discipline as the rest of the Study surfaces.
import { formatClock } from "./studyData";

const TICKS = Array.from({ length: 12 }, (_, i) => {
  const major = i % 3 === 0;
  const angle = ((i * 30 - 90) * Math.PI) / 180;
  const inner = major ? 41.5 : 43.5;
  return {
    key: i,
    major,
    x1: 50 + inner * Math.cos(angle),
    y1: 50 + inner * Math.sin(angle),
    x2: 50 + 48.5 * Math.cos(angle),
    y2: 50 + 48.5 * Math.sin(angle),
  };
});

export function StudyStopwatch({
  seconds,
  running,
  size = 84,
  label = "Focus timer",
  totalSeconds,
}: {
  seconds: number;
  running: boolean;
  size?: number;
  label?: string;
  /** Countdown length. When set, one full dial turn maps to this length, so
   *  the hand and sweep stay relevant to long timers instead of resetting
   *  every minute. */
  totalSeconds?: number;
}) {
  const safe = Math.max(0, Math.round(seconds));
  const text = formatClock(safe);
  const hours = safe >= 3600;
  const fontSize = Math.max(9, Math.round(size * (hours ? 0.15 : 0.21)));

  // Count-up stopwatch: the sweep covers the current minute and the hand
  // points at the current second. Countdown: both show the remaining share
  // of the chosen timer length.
  const R = 40;
  const circumference = 2 * Math.PI * R;
  const total = Math.max(0, Math.round(totalSeconds ?? 0));
  const fraction = total > 0
    ? Math.min(1, Math.max(0, safe / total))
    : (safe % 60) / 60;
  const sweep = fraction * circumference;
  const handAngle = (fraction * 360 - 90) * (Math.PI / 180);
  const handX = 50 + 32 * Math.cos(handAngle);
  const handY = 50 + 32 * Math.sin(handAngle);

  return (
    <span
      class={`study-stopwatch${running ? " is-running" : ""}`}
      style={`width:${size}px;height:${size}px;font-size:${fontSize}px`}
      role="timer"
      aria-live="off"
      aria-label={`${label}: ${text} (${running ? "running" : "paused"})`}
    >
      <svg viewBox="0 0 100 100" aria-hidden="true" focusable="false">
        {TICKS.map((tick) => (
          <line
            key={tick.key}
            class={`study-stopwatch-tick${tick.major ? " major" : ""}`}
            x1={tick.x1}
            y1={tick.y1}
            x2={tick.x2}
            y2={tick.y2}
          />
        ))}
        <circle class="study-stopwatch-track" cx="50" cy="50" r={R} />
        {sweep > 0 ? (
          <circle
            class="study-stopwatch-sweep"
            cx="50"
            cy="50"
            r={R}
            stroke-dasharray={`${sweep} ${circumference}`}
            transform="rotate(-90 50 50)"
          />
        ) : null}
        <line class="study-stopwatch-hand" x1="50" y1="50" x2={handX} y2={handY} />
        <circle class="study-stopwatch-hub" cx="50" cy="50" r="2.6" />
      </svg>
      <span class="study-stopwatch-digits" aria-hidden="true">{text}</span>
    </span>
  );
}

export default StudyStopwatch;
