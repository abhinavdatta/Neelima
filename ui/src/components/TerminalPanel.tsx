// Terminal dock: xterm.js lazily imported on first open, backed by a Rust PTY.
//
// The panel lives at app level and is toggled with CSS visibility, so hiding it
// keeps the xterm instance, its scrollback and its PTY alive. Session ownership
// is tracked separately from visibility and sizing: a session is created only
// after the drawer has been opened once and only while it is visible. A
// workspace change invalidates the old ownership, kills its PTY, and defers the
// replacement until the drawer is next shown.
import { useEffect, useRef, useState } from "preact/hooks";
import "@xterm/xterm/css/xterm.css";
import { getState, setState, toast, useStore } from "../store";
import { cmd } from "../tauri";
import { Icon } from "./Icon";
import SplitPane from "./ui/SplitPane";
import {
  bufferTerminalEvent,
  terminalExitText,
  terminalStatusText,
  terminalWorkspaceName,
  type TerminalEvent,
  type TerminalStatus,
} from "../terminal";
import {
  clampTerminalHeight,
  normalizeStoredTerminalHeight,
  terminalBounds,
  TERMINAL_DEFAULT_HEIGHT,
  type DockBounds,
} from "../terminalDock";
import { terminalTheme, type TokenReader } from "../terminalTheme";

/** Read a CSS custom property from the document root, live. */
function rootTokenReader(): TokenReader {
  const style = getComputedStyle(document.documentElement);
  return (token, fallback = "") => style.getPropertyValue(token).trim() || fallback;
}

interface DockControls {
  start: () => void;
  refit: () => void;
}

export function TerminalPanel({ visible }: { visible: boolean }) {
  const s = useStore();
  const workspace = s.activeWorkspacePath;
  const [attempt, setAttempt] = useState(0);
  const [status, setStatus] = useState<TerminalStatus>(
    workspace ? { kind: "connecting" } : { kind: "noworkspace" },
  );
  const [height, setHeight] = useState(() =>
    normalizeStoredTerminalHeight(getState().settings?.terminal_height),
  );
  const [bounds, setBounds] = useState<DockBounds>(() => terminalBounds(0));
  const hostRef = useRef<HTMLDivElement>(null);
  const dockRef = useRef<HTMLDivElement>(null);
  const controlsRef = useRef<DockControls | null>(null);
  const visibleRef = useRef(visible);
  const openedRef = useRef(false);
  const focusedOnce = useRef(false);
  // Preact can flush the same effect twice when a state update is queued from
  // inside it. A terminal is a process, so one panel must never spawn two PTYs.
  // The ref is cleared by the real cleanup, so workspace/retry reruns still work.
  const effectRunning = useRef(false);
  // Preact may invoke the same effect twice before the first cleanup runs. The
  // duplicate must return the SAME cleanup; returning undefined would replace
  // the registered cleanup and leak the PTY and its listeners on unmount.
  const effectCleanup = useRef<(() => void) | null>(null);
  const heightInitialized = useRef(false);
  // Keep visibility current during render, before effects run, so a workspace
  // change that lands in the same render as a hide never starts a replacement.
  visibleRef.current = visible;

  // Apply the persisted height once settings arrive. A saved value is
  // untrusted: another window may have been much shorter, so it is clamped to
  // the live bounds rather than applied blindly.
  useEffect(() => {
    if (heightInitialized.current || !s.settings) return;
    heightInitialized.current = true;
    const stored = normalizeStoredTerminalHeight(s.settings.terminal_height);
    setHeight(clampTerminalHeight(stored, bounds));
  }, [s.settings, bounds]);

  // Track the workspace height so a restored/dragged drawer never crowds the
  // editor out after the window shrinks. `clientHeight` is 0 before first
  // layout and in jsdom, so fall back to the viewport.
  useEffect(() => {
    const parent = dockRef.current?.parentElement;
    const measure = () => {
      const raw = parent?.clientHeight ?? 0;
      const available = raw > 0 ? raw : typeof window === "undefined" ? 0 : window.innerHeight;
      const next = terminalBounds(available);
      setBounds(next);
      setHeight((current) => clampTerminalHeight(current, next));
    };
    measure();
    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined" && parent) {
      observer = new ResizeObserver(measure);
      observer.observe(parent);
    }
    window.addEventListener("resize", measure);
    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, []);

  // Session effect. It depends only on the workspace identity and an explicit
  // retry; visibility is read from a ref so show/hide and resize never recreate
  // a session. `start()` is the only place a PTY is created.
  useEffect(() => {
    if (effectRunning.current) return effectCleanup.current ?? undefined;
    effectRunning.current = true;
    const myWorkspace = workspace;
    if (!myWorkspace) {
      controlsRef.current = null;
      setStatus({ kind: "noworkspace" });
      effectRunning.current = false;
      return;
    }
    setStatus({ kind: "connecting" });

    let disposed = false;
    let creating = false;
    let alive = false;
    let sessionId: number | null = null;
    let term: import("@xterm/xterm").Terminal | null = null;
    let fit: import("@xterm/addon-fit").FitAddon | null = null;
    let resizeObserver: ResizeObserver | null = null;
    let themeObserver: MutationObserver | null = null;
    let inputDisposable: { dispose(): void } | null = null;
    let pending: TerminalEvent[] = [];

    const writeData = (data: string) => {
      try {
        term?.write(data);
      } catch {
        /* the terminal was disposed while an event was in flight */
      }
    };
    const markExit = (code: number | null) => {
      if (!alive) return;
      alive = false;
      setStatus({ kind: "exited", code });
      try {
        term?.writeln(terminalExitText(code));
      } catch {
        /* disposed */
      }
    };

    // Register BEFORE termCreate: a short-lived shell can emit its prompt (or
    // exit) before the awaited command returns. Buffer those events by session
    // and replay only the id this panel owns.
    const onData = (ev: Event) => {
      if (disposed) return;
      const p = (ev as CustomEvent).detail;
      if (!p || p.kind !== "term-data" || typeof p.data !== "string") return;
      if (sessionId === null) {
        pending = bufferTerminalEvent(pending, {
          kind: "term-data",
          session: Number(p.session),
          data: p.data,
        });
        return;
      }
      if (p.session === sessionId) writeData(p.data);
    };
    const onExit = (ev: Event) => {
      if (disposed) return;
      const p = (ev as CustomEvent).detail;
      if (!p || p.kind !== "term-exit") return;
      if (sessionId === null) {
        pending = bufferTerminalEvent(pending, {
          kind: "term-exit",
          session: Number(p.session),
          code: typeof p.code === "number" ? p.code : null,
        });
        return;
      }
      if (p.session === sessionId) markExit(typeof p.code === "number" ? p.code : null);
    };
    window.addEventListener("term-data", onData);
    window.addEventListener("term-exit", onExit);

    const fitNow = () => {
      if (disposed || !term || !fit || sessionId === null) return;
      // A hidden drawer has no layout box; fitting then would collapse the
      // terminal to 1x1 and resize the live PTY for no reason.
      if (!hostRef.current?.clientWidth || !hostRef.current.clientHeight) return;
      try {
        fit.fit();
        cmd.termResize(sessionId, term.rows, term.cols).catch(() => {});
      } catch {
        /* the host can briefly measure as zero while the drawer animates */
      }
    };

    const start = () => {
      // Both first-open and visibility are required. Hide/show, resizing and
      // view switches all leave sessionId intact and therefore cannot spawn.
      if (disposed || creating || sessionId !== null) return;
      if (!openedRef.current || !visibleRef.current || !myWorkspace) return;
      creating = true;
      setStatus({ kind: "connecting" });
      (async () => {
        try {
          // Lazy-load xterm only when the panel is first opened (bundle splitting).
          const [{ Terminal }, { FitAddon }] = await Promise.all([
            import("@xterm/xterm"),
            import("@xterm/addon-fit"),
          ]);
          if (disposed || !hostRef.current) return;
          // The palette is resolved from the same semantic tokens as the rest
          // of the window (see terminalTheme.ts), never from hardcoded console
          // colors, so the drawer reads as a Neelima surface in every theme.
          const readToken = rootTokenReader();
          term = new Terminal({
            fontFamily: readToken("--v-mono", '"JetBrains Mono", ui-monospace, Consolas, monospace'),
            fontSize: 12.5,
            lineHeight: 1.32,
            cursorBlink: true,
            // Bounded by design; xterm keeps at most this many scrollback lines.
            scrollback: 5000,
            theme: terminalTheme(readToken),
          });
          fit = new FitAddon();
          term.loadAddon(fit);
          term.open(hostRef.current);
          // A palette captured at construction would keep light colors after a
          // theme switch, leaving a white terminal canvas inside a dark window.
          // Re-resolve on every theme/variant/custom-token change.
          const applyTerminalTheme = () => {
            if (disposed || !term) return;
            try {
              term.options.theme = terminalTheme(rootTokenReader());
            } catch {
              /* theme is presentation only; never break the session for it */
            }
          };
          if (typeof MutationObserver !== "undefined") {
            themeObserver = new MutationObserver(applyTerminalTheme);
            themeObserver.observe(document.documentElement, {
              attributes: true,
              attributeFilter: ["data-theme", "data-theme-variant", "style", "class"],
            });
            applyTerminalTheme();
          }
          try {
            fit.fit();
          } catch {
            /* the host can measure as zero during the drawer's first paint */
          }

          let created: number;
          try {
            created = await cmd.termCreate();
          } catch (error) {
            if (!disposed) {
              setStatus({ kind: "error", message: String(error) });
              term.writeln(`\x1b[31mUnable to start the OS terminal: ${String(error)}\x1b[0m`);
            }
            return;
          }
          if (disposed) {
            // The effect was torn down while the backend was spawning; the
            // session outlives this closure, so it must be killed here.
            await cmd.termKill(created).catch(() => {});
            return;
          }
          sessionId = created;
          alive = true;

          // Replay events that arrived while the command was in flight, in order.
          const queued = pending;
          pending = [];
          for (const event of queued) {
            if (event.session !== sessionId) continue;
            if (event.kind === "term-data") writeData(event.data);
            else markExit(event.code ?? null);
          }

          inputDisposable = term.onData((data) => {
            if (disposed || !alive || sessionId === null) return;
            cmd.termWrite(sessionId, data).catch((error) => {
              if (disposed) return;
              alive = false;
              setStatus({ kind: "error", message: `Terminal input failed: ${String(error)}` });
              try {
                term?.writeln(`\r\n\x1b[31mTerminal input failed: ${String(error)}\x1b[0m`);
              } catch {
                /* disposed */
              }
            });
          });

          if (typeof ResizeObserver !== "undefined" && hostRef.current) {
            resizeObserver = new ResizeObserver(() => fitNow());
            resizeObserver.observe(hostRef.current);
          }
          window.addEventListener("resize", fitNow);
          fitNow();
          if (!alive) return;
          setStatus({ kind: "running" });
          // Focus is granted once, on the first created session. Reopening or
          // refitting must not steal focus from the editor.
          if (!focusedOnce.current) {
            focusedOnce.current = true;
            try {
              term.focus();
            } catch {
              /* focus is a convenience, not part of the session contract */
            }
          }
        } catch (error) {
          if (disposed) return;
          setStatus({ kind: "error", message: String(error) });
          try {
            term?.writeln(`\x1b[31mUnable to start the terminal: ${String(error)}\x1b[0m`);
          } catch {
            /* disposed */
          }
        } finally {
          creating = false;
        }
      })();
    };

    const refit = () => {
      if (disposed) return;
      const run = () => fitNow();
      if (typeof requestAnimationFrame !== "undefined") requestAnimationFrame(run);
      else setTimeout(run, 0);
    };

    controlsRef.current = { start, refit };
    // On mount the visibility effect runs after this one and performs the
    // first open; a workspace change while already opened starts right away
    // only if the drawer was visible.
    if (openedRef.current && visibleRef.current) start();

    const cleanup = () => {
      effectRunning.current = false;
      effectCleanup.current = null;
      disposed = true;
      controlsRef.current = null;
      window.removeEventListener("term-data", onData);
      window.removeEventListener("term-exit", onExit);
      window.removeEventListener("resize", fitNow);
      resizeObserver?.disconnect();
      themeObserver?.disconnect();
      inputDisposable?.dispose();
      // The backend also kills every PTY on workspace switch, removal, window
      // destruction and emergency stop; this covers a teardown without one of
      // those events.
      if (sessionId !== null) cmd.termKill(sessionId).catch(() => {});
      try {
        term?.dispose();
      } catch {
        /* already disposed */
      }
      term = null;
      fit = null;
      pending = [];
    };
    effectCleanup.current = cleanup;
    return cleanup;
  }, [workspace, attempt]);

  // Visibility is separate from session ownership. Showing the drawer after a
  // hidden workspace switch creates exactly one replacement; showing it while
  // a live session exists only refits.
  useEffect(() => {
    visibleRef.current = visible;
    if (!visible) return;
    openedRef.current = true;
    const controls = controlsRef.current;
    if (!controls) return;
    controls.start();
    controls.refit();
  }, [visible]);

  const persistHeight = (value: number) => {
    const settings = getState().settings;
    if (!settings) return;
    const next = clampTerminalHeight(value, bounds);
    if (settings.terminal_height === next) return;
    cmd
      .settingsSet({ ...settings, terminal_height: next })
      .then((saved) => {
        if (saved) setState({ settings: saved });
      })
      .catch((error) => toast("warn", `Could not remember the terminal height: ${String(error)}`));
  };

  const canRetry = status.kind === "error" || status.kind === "exited";
  const heightNow = clampTerminalHeight(height, bounds);

  return (
    <div
      ref={dockRef}
      class={`terminal-dock${visible ? "" : " terminal-dock-hidden"}`}
      style={`height:${heightNow}px`}
      aria-hidden={visible ? undefined : "true"}
    >
      <SplitPane
        width={heightNow}
        bounds={bounds}
        orientation="horizontal"
        class="term-split"
        label="Resize terminal"
        defaultWidth={clampTerminalHeight(TERMINAL_DEFAULT_HEIGHT, bounds)}
        onWidth={(next) => setHeight(clampTerminalHeight(next, bounds))}
        onCommit={persistHeight}
      />
      <div class="terminal-drawer">
        <div class="term-head">
          <span class="term-title">
            Terminal{" "}
            <span class="term-platform" title={workspace ?? undefined}>
              interactive shell · {terminalWorkspaceName(workspace)}
            </span>
          </span>
          <span
            class={`term-status term-status-${status.kind}`}
            role="status"
            aria-live="polite"
            title={status.kind === "error" ? status.message : undefined}
          >
            {terminalStatusText(status)}
          </span>
          <div class="term-head-actions">
            {canRetry ? (
              <button class="term-retry" onClick={() => setAttempt((n) => n + 1)}>
                Restart
              </button>
            ) : null}
            <button
              class="ghost icon-button"
              aria-label="Hide terminal"
              title="Hide terminal"
              onClick={() => setState({ terminalOpen: false })}
            >
              <Icon name="chevron" size={16} />
            </button>
          </div>
        </div>
        <div class="term-host" ref={hostRef}>
          {!workspace ? (
            <div class="term-empty-state">Open a project folder to use the terminal.</div>
          ) : null}
        </div>
      </div>
    </div>
  );
}

export default TerminalPanel;
