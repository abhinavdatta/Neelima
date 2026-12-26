// One shared 1-second wall-clock tick for UI surfaces that show elapsed time
// or "now" (study timers, session clocks). Each surface used to run its own
// `setInterval(…, 1000)`: several independent wakeups per second doing the
// same work while a study session was open. A single interval fans out to
// subscribers, self-idles when the last one unsubscribes, and stops entirely
// while the document is hidden — a clock label nobody can see must not keep
// the renderer waking once per second. Subscribers re-render from Date.now(),
// so a paused stretch self-corrects on the next visible tick.

type TickFn = (nowEpochMs: number) => void;

const subscribers = new Set<TickFn>();
let intervalId: number | null = null;
let visibilityBound = false;

function ensureStarted(): void {
  if (intervalId !== null) return;
  // A hidden window gets no ticks at all; the visibility listener restarts
  // the fan-out when the surface becomes visible again.
  if (typeof document !== "undefined" && document.hidden) return;
  intervalId = window.setInterval(() => {
    const now = Date.now();
    for (const fn of subscribers) fn(now);
  }, 1000);
  if (!visibilityBound && typeof document !== "undefined") {
    visibilityBound = true;
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) {
        if (intervalId !== null) {
          window.clearInterval(intervalId);
          intervalId = null;
        }
      } else if (subscribers.size > 0) {
        ensureStarted();
      }
    });
  }
}

/** Subscribe to the shared 1-second tick. Returns the unsubscribe function. */
export function onTick(fn: TickFn): () => void {
  subscribers.add(fn);
  ensureStarted();
  return () => {
    subscribers.delete(fn);
    if (subscribers.size === 0 && intervalId !== null) {
      window.clearInterval(intervalId);
      intervalId = null;
    }
  };
}
