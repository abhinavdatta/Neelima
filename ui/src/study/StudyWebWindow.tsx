import { useEffect, useRef, useState } from "preact/hooks";
import { Icon } from "../components/Icon";
import { cmd } from "../tauri";

/** Study's window onto a browser chat (ChatGPT, Claude, Gemini…).
 *
 *  The page itself is a native webview painted above this overlay: Neelima
 *  only reports the host area's rectangle and asks Rust to show the provider
 *  pane there. The person signs in (or checks the provider chat) inside
 *  Neelima, and closing this overlay hides the page without reloading it. */
export function StudyWebWindow({
  profileId,
  name,
  onClose,
}: {
  profileId: string;
  name: string;
  onClose: () => void;
}) {
  const host = useRef<HTMLDivElement | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const reportRect = () => {
      const el = host.current;
      if (!el) return;
      const r = el.getBoundingClientRect();
      if (r.width < 8 || r.height < 8) return;
      const dpr = window.devicePixelRatio || 1;
      cmd.webviewRect(
        Math.round(r.left * dpr),
        Math.round((r.top + window.scrollY) * dpr),
        Math.round(r.width * dpr),
        Math.round(r.height * dpr),
      ).catch(() => {});
    };
    reportRect();
    const observer = typeof ResizeObserver === "function" ? new ResizeObserver(reportRect) : null;
    if (host.current) observer?.observe(host.current);
    window.addEventListener("resize", reportRect);
    // Give the overlay one frame to lay out before the webview is revealed
    // over the host area.
    const openTimer = window.setTimeout(() => {
      reportRect();
      cmd.providersLogin(profileId).catch((reason) => setError(String(reason)));
    }, 60);
    return () => {
      window.clearTimeout(openTimer);
      observer?.disconnect();
      window.removeEventListener("resize", reportRect);
      // Hide, never destroy: the provider page must stay alive so an answer
      // can finish while the Study screen is showing again.
      cmd.webviewMode("chat").catch(() => {});
    };
  }, [profileId]);

  return (
    <section class="study-web-window" role="dialog" aria-modal="true" aria-label={`${name} browser window`}>
      <header class="study-web-window-head">
        <div class="study-web-window-title">
          <span class="study-web-window-icon" aria-hidden="true"><Icon name="compass" size={17} /></span>
          <div>
            <h2>{name}</h2>
            <p>Sign in or check the chat here. The page runs inside Neelima, and Study asks it your next question.</p>
          </div>
        </div>
        <button type="button" class="study-web-window-close" onClick={onClose}>
          <Icon name="arrow-left" size={15} />
          <span>Back to Study</span>
        </button>
      </header>
      {error ? <p class="study-web-window-error" role="alert">{error}</p> : null}
      <div class="study-web-window-host" ref={host} />
    </section>
  );
}
