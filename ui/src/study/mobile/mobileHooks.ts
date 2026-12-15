import { useEffect, useState } from "preact/hooks";
import type { RefObject } from "preact";

/** Refresh the clock on visibility/focus changes, so a timer that was
 *  suspended in the background shows the true elapsed time at once. The
 *  authoritative time is always Date.now() against the stored startedAt. */
export function useStudyNow(running: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!running) return;
    const tick = () => setNow(Date.now());
    const onVisibility = () => {
      if (document.visibilityState !== "hidden") tick();
    };
    tick();
    const id = window.setInterval(tick, 1000);
    // Node timers have unref(); browsers return a number. Never keep a
    // test process alive just to refresh a clock.
    (id as unknown as { unref?: () => void }).unref?.();
    window.addEventListener("focus", tick);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.clearInterval(id);
      window.removeEventListener("focus", tick);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [running]);
  useEffect(() => {
    setNow(Date.now());
  }, [running]);
  return now;
}

/** Publish the visual viewport size and offset on the mobile Study root.
 *  When a soft keyboard overlays the WebView, the chat layout can shrink to
 *  the visible area instead of letting the composer hide behind the keyboard. */
export function useMobileVisualViewport(rootRef: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const update = () => {
      const viewport = window.visualViewport;
      const height = viewport?.height ?? window.innerHeight;
      const offsetTop = viewport?.offsetTop ?? 0;
      root.style.setProperty("--study-vv-height", `${Math.round(height)}px`);
      root.style.setProperty("--study-vv-top", `${Math.round(offsetTop)}px`);
    };
    update();
    const viewport = window.visualViewport;
    viewport?.addEventListener("resize", update);
    viewport?.addEventListener("scroll", update);
    window.addEventListener("resize", update);
    return () => {
      viewport?.removeEventListener("resize", update);
      viewport?.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
    };
  }, [rootRef]);
}
