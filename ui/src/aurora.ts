// Random aurora spots for the waves and bloom styles (merged aurora mockup).
//
// The panel markup already holds three spot carriers (`.aurora-spot`); this
// module samples three well-spread points, puts a carrier on each, gives every
// carrier its own two-axis wander, and every 10–20 s moves the lights while
// they are dimmed (the glow-down), so a move never reads as a jump. The flower
// style is fixed by design, so it is skipped here — it never moves.
//
// Everything here only sets inline variables and left/top; the motion itself
// stays in CSS (aurora.css), so the work stays on the GPU.

const SAFE_X = [12, 88] as const;
const SAFE_Y = [14, 86] as const;
const MIN_GAP = 26;
const AUTO_MIN_MS = 10_000;
const AUTO_MAX_MS = 20_000;
const DIP_MS = 1900;
const DIP_SWAP = 0.45;
const DIP_CLEAR = 1.03;

interface Point {
  x: number;
  y: number;
}

function samplePoints(count: number): Point[] {
  const points: Point[] = [];
  let guard = 0;
  while (points.length < count && guard < 500) {
    guard += 1;
    const point = {
      x: SAFE_X[0] + Math.random() * (SAFE_X[1] - SAFE_X[0]),
      y: SAFE_Y[0] + Math.random() * (SAFE_Y[1] - SAFE_Y[0]),
    };
    // Vertical distance counts more, so the lights spread across a wide panel
    // instead of stacking down one column.
    const spread = points.every((other) => Math.hypot(point.x - other.x, (point.y - other.y) * 1.35) >= MIN_GAP);
    if (spread) points.push(point);
  }
  while (points.length < count) {
    points.push({
      x: SAFE_X[0] + Math.random() * (SAFE_X[1] - SAFE_X[0]),
      y: SAFE_Y[0] + Math.random() * (SAFE_Y[1] - SAFE_Y[0]),
    });
  }
  return points;
}

function place(spot: HTMLElement, point: Point): void {
  spot.style.left = `${point.x.toFixed(1)}%`;
  spot.style.top = `${point.y.toFixed(1)}%`;
}

function currentSpeed(root: HTMLElement): number {
  const value = Number.parseFloat(getComputedStyle(root).getPropertyValue("--wave-speed"));
  return Number.isFinite(value) && value > 0 ? value : 1;
}

/**
 * Start the wandering spots. Returns a cleanup that clears the timer and
 * removes the sampled positions, so the layer falls back to its CSS anchors.
 */
export function startAuroraSpots(): () => void {
  if (typeof document === "undefined") return () => {};
  const root = document.documentElement;
  const spots = Array.from(document.querySelectorAll<HTMLElement>(".aurora-spot"));
  if (spots.length === 0) return () => {};
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");

  // First placement: no glide, the lights simply start where they were sampled.
  for (const spot of spots) spot.style.transition = "none";
  samplePoints(spots.length).forEach((point, index) => place(spots[index], point));
  for (const spot of spots) {
    // Wander personality is set once: changing a delay mid-flight would jump.
    spot.style.setProperty("--amp", (1.8 + Math.random() * 1.6).toFixed(2));
    spot.style.setProperty("--wdx", `${(10 + Math.random() * 5).toFixed(1)}s`);
    spot.style.setProperty("--wdy", `${(13 + Math.random() * 6).toFixed(1)}s`);
    spot.style.setProperty("--wxdel", `-${(Math.random() * 10).toFixed(2)}s`);
    spot.style.setProperty("--wydel", `-${(Math.random() * 12).toFixed(2)}s`);
  }
  root.dataset.auroraSpots = "on";
  const frame = requestAnimationFrame(() => {
    for (const spot of spots) spot.style.transition = "";
  });

  // Decorative motion must not run for an off-screen window: while hidden or
  // minimized the compositor is told to pause every aurora animation (see the
  // data-aurora-paused rule in aurora.css). This is a pure CPU/GPU saving with
  // zero visual effect — nothing is visible while the flag is set.
  const onVisibility = () => {
    if (document.hidden) root.dataset.auroraPaused = "1";
    else delete root.dataset.auroraPaused;
  };
  document.addEventListener("visibilitychange", onVisibility);
  if (document.hidden) root.dataset.auroraPaused = "1";

  let timer = 0;
  let swaps: number[] = [];

  const schedule = () => {
    window.clearTimeout(timer);
    timer = window.setTimeout(glowDown, AUTO_MIN_MS + Math.random() * (AUTO_MAX_MS - AUTO_MIN_MS));
  };

  const glowDown = () => {
    schedule();
    // The flower is fixed, and a turned-off aurora or a reduced-motion
    // preference must never move anything.
    if (root.dataset.auroraStyle === "flower") return;
    if (root.dataset.aurora === "off") return;
    if (reduced.matches) return;

    const speed = currentSpeed(root);
    const swapAt = Math.round((DIP_MS * DIP_SWAP) / speed);
    const clearAt = Math.round((DIP_MS * DIP_CLEAR) / speed);
    for (const spot of spots) spot.classList.add("aurora-dip");

    swaps.push(window.setTimeout(() => {
      const points = samplePoints(spots.length);
      for (const spot of spots) spot.style.transition = "none";
      points.forEach((point, index) => place(spots[index], point));
      // Flush styles so the jump lands while the lights are invisible.
      void spots[0].offsetWidth;
      for (const spot of spots) spot.style.transition = "";
    }, swapAt));

    swaps.push(window.setTimeout(() => {
      for (const spot of spots) spot.classList.remove("aurora-dip");
    }, clearAt));
  };

  schedule();

  return () => {
    window.clearTimeout(timer);
    for (const swap of swaps) window.clearTimeout(swap);
    swaps = [];
    cancelAnimationFrame(frame);
    document.removeEventListener("visibilitychange", onVisibility);
    delete root.dataset.auroraPaused;
    for (const spot of spots) {
      spot.classList.remove("aurora-dip");
      spot.style.removeProperty("left");
      spot.style.removeProperty("top");
      spot.style.removeProperty("transition");
    }
    delete root.dataset.auroraSpots;
  };
}
