// Window-drag guards for the frameless windows (decorations: false).
//
// Root cause fixed here (BUG-0045): on a MAXIMIZED frameless window, Tauri's
// drag-region script still calls start_dragging. tao 0.38.0 sets its
// `dragging` flag BEFORE posting WM_NCLBUTTONDOWN and only clears it on
// WM_EXITSIZEMOVE — but Windows never enters the caption-drag move loop for a
// maximized window. The flag therefore sticks true forever and every later
// drag attempt is a silent no-op, even after the window is restored. The
// window becomes unmovable until the app restarts.
//
// This module installs one document-level CAPTURE-phase mousedown listener
// that runs before Tauri's own drag script:
// - maximized: block Tauri's script (the poison path), track the press, and
//   if the mouse moves past a small threshold, unmaximize and start dragging
//   — the same drag-to-restore behaviour native apps (Chrome, Explorer) have.
//   A plain click on a maximized titlebar does NOT restore.
// - not maximized: do nothing; Tauri's own drag-region script handles the
//   drag exactly as before.
//
// All drag-region surfaces (title bar, mode-selection header, Study Mode
// header) are covered, because the listener matches any element carrying
// data-tauri-drag-region that is the actual mousedown target.
import { getCurrentWindow } from "@tauri-apps/api/window";

const DRAG_ATTR = "data-tauri-drag-region";
/** Movement (px) before a press on a maximized window counts as a drag. */
const DRAG_THRESHOLD_PX = 6;

export interface DragWindowLike {
  isMaximized: () => Promise<boolean>;
  unmaximize: () => Promise<void>;
  startDragging: () => Promise<void>;
  listen: (event: string, handler: () => void) => Promise<() => void>;
}

export interface WindowDragOptions {
  /** Injectable for tests; defaults to the real Tauri window. */
  resolveWindow?: () => DragWindowLike | null;
}

export function installWindowDragFix(options: WindowDragOptions = {}): () => void {
  const resolve = options.resolveWindow ?? defaultResolve;
  let maximized = false;
  let tracking: { x: number; y: number; window: DragWindowLike } | null = null;

  const refresh = () => {
    const win = resolve();
    if (!win) return;
    win.isMaximized()
      .then((value) => {
        maximized = value;
      })
      .catch(() => {
        // Not in Tauri (tests/browser preview) — leave the cached state.
      });
  };

  const unlistenResize = safeListen(() => resolve()?.listen("tauri://resize", refresh));

  const onMouseDown = (event: Event) => {
    const mouse = event as MouseEvent;
    if (mouse.button !== 0) return;
    const target = mouse.target as HTMLElement | null;
    // Tauri's own semantics: the drag region must be the hit-test target
    // itself (a bare attribute is not inherited by children).
    if (!target || !target.hasAttribute(DRAG_ATTR)) return;
    const win = resolve();
    if (!win) return;
    if (!maximized) return; // normal case — Tauri's drag script handles it

    // Maximized: the OS move loop will never start, and tao's `dragging`
    // flag would poison every future drag. Take over this press.
    mouse.stopImmediatePropagation();
    mouse.preventDefault();
    tracking = { x: mouse.clientX, y: mouse.clientY, window: win };
  };

  const onMouseMove = (event: Event) => {
    if (!tracking) return;
    const mouse = event as MouseEvent;
    const dx = mouse.clientX - tracking.x;
    const dy = mouse.clientY - tracking.y;
    if (dx * dx + dy * dy < DRAG_THRESHOLD_PX * DRAG_THRESHOLD_PX) return;
    const { window: win } = tracking;
    tracking = null;
    // Restore first (a maximized window cannot be dragged), then hand the
    // gesture to the OS move loop. unmaximize is a no-op when not maximized,
    // so a stale maximized cache can never accidentally maximize.
    void win
      .unmaximize()
      .then(() => win.startDragging())
      .catch(() => {
        // Window API unavailable (tests / non-Tauri hosts) — nothing to do.
      });
  };

  const onMouseUp = () => {
    tracking = null;
  };

  document.addEventListener("mousedown", onMouseDown, true);
  document.addEventListener("mousemove", onMouseMove, true);
  document.addEventListener("mouseup", onMouseUp, true);
  refresh();

  return () => {
    document.removeEventListener("mousedown", onMouseDown, true);
    document.removeEventListener("mousemove", onMouseMove, true);
    document.removeEventListener("mouseup", onMouseUp, true);
    void unlistenResize.then((off) => off()).catch(() => {});
  };
}

function defaultResolve(): DragWindowLike | null {
  try {
    const win = getCurrentWindow();
    return {
      isMaximized: () => win.isMaximized(),
      unmaximize: () => win.unmaximize(),
      startDragging: () => win.startDragging(),
      listen: (event, handler) => win.listen(event, handler),
    };
  } catch {
    // Outside Tauri (tests, browser preview): nothing to guard.
    return null;
  }
}

function safeListen(factory: () => Promise<() => void> | undefined): Promise<() => void> {
  try {
    return Promise.resolve(factory() ?? (() => {}));
  } catch {
    return Promise.resolve(() => {});
  }
}
