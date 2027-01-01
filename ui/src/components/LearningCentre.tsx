// Learning Centre: step-by-step walkthroughs over the real application UI.
// Each tutorial spotlights one live control at a time (mask + cutout), anchors
// an explanatory bubble to it, and moves with Back/Next/Skip or the keyboard.
// The overlay is modal while a step is active; nothing is clicked on the
// user's behalf except the tutorial's own navigation `action` (for example
// opening Settings, or switching Coding/Study Mode), which is undone when the
// walkthrough exits.
import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import { setState } from "../store";
import { trapTab } from "../focusTrap";
import { Icon } from "./Icon";
import "../learning.css";

export interface LearnStep {
  /** CSS selector of the live control this step explains. */
  target?: string;
  title: string;
  body: string;
  /** Short instruction shown under the body ("Click the box and start typing"). */
  hint?: string;
  /** Runs when the step starts, e.g. opening the surface the target lives on. */
  action?: () => void;
}

export interface LearnTutorial {
  id: string;
  title: string;
  category: "Chat" | "Providers" | "Safety" | "Workspace" | "Modes";
  minutes: number;
  summary: string;
  steps: LearnStep[];
  /** Restores the surface the tutorial changed (e.g. closes Settings). */
  onExit?: () => void;
}

const openSettings = () => setState({ settingsOpen: true });
const closeSettings = () => setState({ settingsOpen: false });

/** Switch application mode through the same request event the mode picker
 * uses (App.tsx listens and commits it through the Rust mode session). */
const requestMode = (mode: "coding" | "study") => {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent("neelima:mode-request", { detail: { mode } }));
};

export const LEARN_TUTORIALS: LearnTutorial[] = [
  {
    id: "first-message",
    title: "Send your first message",
    category: "Chat",
    minutes: 2,
    summary: "Write a prompt, choose how often Neelima asks before acting, and send it.",
    steps: [
      {
        target: ".composer textarea",
        title: "Write what you want",
        body: "The box at the bottom is the composer. Describe the task in plain language; Neelima plans the work from this prompt.",
        hint: "Click the box and start typing.",
      },
      {
        target: ".composer .capsule-chip[title='Change permission mode']",
        title: "Decide how much to ask",
        body: "This switch sets the permission mode. \"Ask every time\" pauses before each tool call; \"Full access\" lets a task run without prompts. Start with asking until you trust the workflow.",
      },
      {
        target: ".composer .send-btn[aria-label='Send task']",
        title: "Send the task",
        body: "The send button lights up once the prompt has text. Sending creates a task record and starts the agent with the provider shown on the right.",
        hint: "Send with the button or Ctrl+Enter.",
      },
      {
        target: ".content",
        title: "Follow the reply",
        body: "Neelima streams its answer here. Tool calls appear as cards you can approve or reject, and the whole exchange is saved to this project's history.",
      },
    ],
  },
  {
    id: "choose-provider",
    title: "Choose a provider",
    category: "Providers",
    minutes: 3,
    summary: "Switch between ChatGPT in the browser, a local model, or an API provider.",
    steps: [
      {
        target: ".composer .aiq-model-button",
        title: "The provider switch",
        body: "The name on the right of the composer is the active provider: a browser chat you signed into, a local model such as Ollama, or a hosted API. Click it to pick another one.",
      },
      {
        target: ".rail-button.rail-settings",
        title: "Providers live in Settings",
        body: "Browser profiles, local models and API keys are managed in Settings. The next step opens it for you.",
        hint: "Nothing is sent anywhere by opening Settings.",
        action: openSettings,
      },
      {
        target: ".settings-nav",
        title: "Pick a provider type",
        body: "In the Providers section you can add a browser chat profile, point Neelima at Ollama or LM Studio, or save an API key. Changes apply after you save Settings.",
      },
    ],
    onExit: closeSettings,
  },
  {
    id: "permissions",
    title: "Keep work safe with approvals",
    category: "Safety",
    minutes: 2,
    summary: "How permission modes and approval cards protect your files.",
    steps: [
      {
        target: ".composer .capsule-chip[title='Change permission mode']",
        title: "Three permission modes",
        body: "\"Ask every time\" confirms every tool call. \"Ask for writes\" only pauses before files or commands change something. \"Full access\" runs unattended; use it only for trusted work.",
      },
      {
        target: ".content",
        title: "Approval cards",
        body: "When a task needs permission, a card appears in the conversation with the exact command or file change. Nothing runs until you approve it, and a rejection ends that step.",
      },
      {
        target: ".chat-checkpoints summary",
        title: "Snapshots as a safety net",
        body: "Neelima records checkpoints inside each chat before risky work. Open this section any time to inspect or restore a snapshot of the workspace.",
      },
    ],
  },
  {
    id: "workspace-files",
    title: "Bring in your project files",
    category: "Workspace",
    minutes: 2,
    summary: "Add a folder, browse it, and let Neelima read the files you choose.",
    steps: [
      {
        target: ".rail-button[aria-label='Select project folder']",
        title: "Add a project folder",
        body: "The folder button in the rail opens the native picker. Neelima works inside the folder you add and keeps its history per workspace.",
      },
      {
        target: ".rail-button[aria-label='Tools and files']",
        title: "Browse and search",
        body: "The Tools and files menu opens the project explorer, search across files, the plugin marketplace and automations.",
      },
      {
        target: ".composer .task-context-picker summary[title^='Project context']",
        title: "Share only what you choose",
        body: "Project context is off until you turn it on. When enabled, you confirm exactly which files Neelima may read, and it never sends the rest.",
      },
    ],
  },
  {
    id: "study-mode",
    title: "Switch to Study Mode",
    category: "Modes",
    minutes: 1,
    summary: "Keep study material separate from your coding workspaces.",
    steps: [
      {
        target: ".mode-switch-control",
        title: "Change mode",
        body: "The button at the top returns to the mode chooser. Coding and Study keep separate histories and settings, so a study session never mixes with project work.",
      },
      {
        target: ".composer",
        title: "Same composer, different workspace",
        body: "Study Mode has its own library, reader and focus timer, and its conversation works the same way as this one: write, send, and follow the answer.",
      },
    ],
  },
  {
    id: "study-mode-basics",
    title: "Find your way around Study Mode",
    category: "Modes",
    minutes: 2,
    summary: "A tour of the Study workspace: destinations, the composer, and importing material.",
    steps: [
      {
        target: ".mode-switch-control",
        title: "Switching over",
        body: "Coding and Study are separate workspaces with their own histories. This step switches to Study Mode for you so the rest of the tour can point at its controls.",
        hint: "Nothing you have open in Coding is closed — switching back is one click.",
        action: () => requestMode("study"),
      },
      {
        target: ".study-nav-item",
        title: "Study destinations",
        body: "Study Mode keeps its own navigation: a fresh chat, Home, the Library and Search. Each one is a screen of its own, and the study history stays separate from your coding tasks.",
      },
      {
        target: ".study-composer",
        title: "The Study composer",
        body: "Ask questions about your study material here, or chat with a provider without touching your coding workspaces. The reply and any follow-up stay in the study conversation.",
      },
      {
        target: ".study-import-row",
        title: "Import study material",
        body: "The Library import reads a file (or pasted text) into your local Study library. Nothing is uploaded; the material stays on this computer and feeds the reader and practice cards.",
      },
    ],
    onExit: () => requestMode("coding"),
  },
];

const STORAGE_KEY = "nel.learn.v1";
const INVITE_KEY = "nel.learn.inviteDismissed";

interface Progress {
  [tutorialId: string]: { completedAt: number; steps: number };
}

function readProgress(): Progress {
  try {
    const raw = typeof localStorage !== "undefined" ? localStorage.getItem(STORAGE_KEY) : null;
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Progress) : {};
  } catch {
    return {};
  }
}

function writeProgress(progress: Progress): void {
  try {
    if (typeof localStorage !== "undefined") localStorage.setItem(STORAGE_KEY, JSON.stringify(progress));
  } catch { /* storage may be unavailable; the tour still works for this session */ }
}

export interface Placement {
  left: number;
  top: number;
  width: number;
  /** Spotlighted control rectangle, or null when the target is not present. */
  rect: { left: number; top: number; width: number; height: number } | null;
  above: boolean;
}

const BUBBLE_WIDTH = 320;
const GAP = 12;
const EDGE = 12;
const BUBBLE_ESTIMATED_HEIGHT = 236;

/** Anchor the bubble next to the spotlighted control, flipping above it when
 * there is no room below and clamping it inside the viewport. Without a
 * target the bubble sits in the middle of the viewport. */
export function placeBubble(rect: DOMRect | null, viewport: { width: number; height: number }): Placement {
  const width = Math.min(BUBBLE_WIDTH, viewport.width - EDGE * 2);
  if (!rect || rect.width === 0 || rect.height === 0) {
    return {
      left: Math.max(EDGE, (viewport.width - width) / 2),
      top: Math.max(EDGE, viewport.height / 2 - BUBBLE_ESTIMATED_HEIGHT / 2),
      width,
      rect: null,
      above: false,
    };
  }
  let left = rect.left + rect.width / 2 - width / 2;
  left = Math.max(EDGE, Math.min(left, viewport.width - width - EDGE));
  const spaceBelow = viewport.height - rect.bottom;
  const above = spaceBelow < BUBBLE_ESTIMATED_HEIGHT + GAP + EDGE && rect.top > spaceBelow;
  const top = above
    ? Math.max(EDGE, rect.top - BUBBLE_ESTIMATED_HEIGHT - GAP)
    : Math.min(rect.bottom + GAP, Math.max(EDGE, viewport.height - BUBBLE_ESTIMATED_HEIGHT - EDGE));
  return {
    left,
    top,
    width,
    rect: { left: rect.left, top: rect.top, width: rect.width, height: rect.height },
    above,
  };
}

export const LEARN_START_EVENT = "neelima:learn-start";
export const LEARN_PROGRESS_EVENT = "neelima:learn-progress";

/** Open a walkthrough from anywhere (the catalogue, Settings, help links). The
 * always-mounted host picks this up, switches to the chat surface so the
 * spotlighted controls exist, and runs the overlay. */
export function startTutorial(id: string): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(LEARN_START_EVENT, { detail: { id } }));
}

/** The catalogue page. Completion state lives in localStorage; the page
 * re-reads it whenever the host records or clears progress. */
export default function LearningCentre() {
  const [progress, setProgress] = useState<Progress>(() => readProgress());
  useEffect(() => {
    const refresh = () => setProgress(readProgress());
    window.addEventListener(LEARN_PROGRESS_EVENT, refresh);
    return () => window.removeEventListener(LEARN_PROGRESS_EVENT, refresh);
  }, []);
  const isCompleted = (id: string) => Boolean(progress[id]);
  const completedCount = LEARN_TUTORIALS.filter((tutorial) => isCompleted(tutorial.id)).length;
  const resetProgress = () => {
    writeProgress({});
    setProgress({});
    window.dispatchEvent(new CustomEvent(LEARN_PROGRESS_EVENT));
  };

  return (
    <section class="pane learn-page" aria-label="Learning Centre">
      <header class="learn-head">
        <span class="learn-eyebrow">Learning Centre</span>
        <h1>Learn Neelima step by step</h1>
        <p>
          Short walkthroughs that spotlight the real controls on screen. Nothing is clicked for you;
          follow along, then try each step yourself.
        </p>
        {completedCount > 0 ? (
          <p class="learn-progress-line">
            {completedCount} of {LEARN_TUTORIALS.length} completed
            <button type="button" class="learn-quiet" onClick={resetProgress}>Reset progress</button>
          </p>
        ) : null}
      </header>

      <ul class="learn-list">
        {LEARN_TUTORIALS.map((tutorial) => {
          const completed = isCompleted(tutorial.id);
          return (
            <li key={tutorial.id} class={`learn-card${completed ? " is-completed" : ""}`}>
              <div class="learn-card-body">
                <span class="learn-card-meta">
                  <span class="learn-category">{tutorial.category}</span>
                  <span>{tutorial.steps.length} steps</span>
                  <span>about {tutorial.minutes} min</span>
                  {completed ? <span class="learn-done-tag"><Icon name="check" size={12} /> Completed</span> : null}
                </span>
                <h2>{tutorial.title}</h2>
                <p>{tutorial.summary}</p>
              </div>
              <button type="button" class="learn-start" onClick={() => startTutorial(tutorial.id)} aria-label={`${completed ? "Restart" : "Start"} tutorial: ${tutorial.title}`}>
                <Icon name="play" size={14} /> {completed ? "Restart" : "Start"}
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** First-run invitation (Task B1): one quiet banner on the chat home of a
 * fresh profile — no progress recorded and no tasks yet. Dismissing it (or
 * finishing any walkthrough) records `nel.learn.inviteDismissed` and it never
 * shows again. Rendered by the always-mounted host, so it works without the
 * catalogue page being open. */
export function LearnInvite({ tasksCount }: { tasksCount: number }) {
  const [dismissed, setDismissed] = useState(() => {
    try {
      return typeof localStorage !== "undefined" && localStorage.getItem(INVITE_KEY) === "1";
    } catch {
      return true;
    }
  });
  if (dismissed) return null;
  const hasProgress = (() => {
    try {
      return typeof localStorage !== "undefined" && !!localStorage.getItem(STORAGE_KEY);
    } catch {
      return true;
    }
  })();
  if (hasProgress || tasksCount > 0) return null;
  const dismiss = () => {
    try {
      localStorage.setItem(INVITE_KEY, "1");
    } catch { /* storage unavailable: hide for this session only */ }
    setDismissed(true);
  };
  return (
    <aside class="learn-invite" aria-label="Tour invitation">
      <span class="learn-invite-icon" aria-hidden="true"><Icon name="play" size={15} /></span>
      <div class="learn-invite-copy">
        <strong>New here?</strong>
        <span>Take the 2-minute tour — writing a prompt, permission modes, and sending your first task.</span>
      </div>
      <div class="learn-invite-actions">
        <button type="button" class="learn-next" onClick={() => startTutorial("first-message")}>Take the 2-minute tour</button>
        <button type="button" class="learn-quiet" onClick={dismiss} aria-label="Dismiss the tour invitation">Dismiss</button>
      </div>
    </aside>
  );
}

/** Always-mounted walkthrough host (mounted once in App, like the image
 * lightbox). It survives view changes, so a tutorial can switch surfaces
 * (chat, Settings, Study Mode) while keeping its overlay and progress. */
export function LearningCentreHost() {
  const [active, setActive] = useState<{ tutorial: LearnTutorial; index: number } | null>(null);
  const [done, setDone] = useState<LearnTutorial | null>(null);
  const [placement, setPlacement] = useState<Placement | null>(null);
  const nextButton = useRef<HTMLButtonElement | null>(null);
  const startFocus = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const onStart = (event: Event) => {
      const id = (event as CustomEvent<{ id?: string }>).detail?.id;
      const tutorial = LEARN_TUTORIALS.find((candidate) => candidate.id === id);
      if (!tutorial) return;
      // The spotlighted controls live on the chat surface; the catalogue page
      // unmounts behind the overlay, which this host outlives.
      setState({ view: "chat" });
      setDone(null);
      setActive({ tutorial, index: 0 });
    };
    window.addEventListener(LEARN_START_EVENT, onStart as EventListener);
    return () => window.removeEventListener(LEARN_START_EVENT, onStart as EventListener);
  }, []);

  const saveProgress = (next: Progress) => {
    writeProgress(next);
    window.dispatchEvent(new CustomEvent(LEARN_PROGRESS_EVENT));
  };

  const measure = () => {
    const step = active ? active.tutorial.steps[active.index] : null;
    const element = step?.target ? document.querySelector(step.target) : null;
    setPlacement(placeBubble(element ? element.getBoundingClientRect() : null, { width: window.innerWidth, height: window.innerHeight }));
  };

  const finish = () => {
    if (!active) return;
    const tutorial = active.tutorial;
    tutorial.onExit?.();
    const progress = readProgress();
    saveProgress({ ...progress, [tutorial.id]: { completedAt: Date.now(), steps: tutorial.steps.length } });
    setActive(null);
    setDone(tutorial);
  };

  const next = () => {
    if (!active) return;
    if (active.index >= active.tutorial.steps.length - 1) { finish(); return; }
    setActive({ ...active, index: active.index + 1 });
  };

  const back = () => {
    if (!active) return;
    setActive({ ...active, index: Math.max(0, active.index - 1) });
  };

  const skip = () => {
    if (!active) return;
    active.tutorial.onExit?.();
    setActive(null);
    restoreStartFocus();
  };

  /** Focus returns to the control that started the walkthrough (the Start
   * button) when it is still connected; otherwise the body keeps focus. */
  const restoreStartFocus = () => {
    const element = startFocus.current;
    startFocus.current = null;
    if (element && typeof element.isConnected === "boolean" && element.isConnected) {
      element.focus();
    } else if (typeof document !== "undefined") {
      document.body.focus?.();
    }
  };

  const markNotDone = (id: string) => {
    const progress = readProgress();
    delete progress[id];
    saveProgress(progress);
    setDone(null);
  };

  useLayoutEffect(() => {
    if (active && !startFocus.current) {
      startFocus.current = (typeof document !== "undefined" ? document.activeElement : null) as HTMLElement | null;
    }
    if (!active) { setPlacement(null); return; }
    const step = active.tutorial.steps[active.index];
    step?.action?.();
    measure();
    nextButton.current?.focus();
    // A step's action can switch surfaces (Settings, Study Mode) whose
    // controls mount after this pass; re-measure after the surfaces settle.
    const timers = [setTimeout(measure, 250), setTimeout(measure, 750)];
    const onMove = () => measure();
    window.addEventListener("resize", onMove);
    window.addEventListener("scroll", onMove, true);
    return () => {
      for (const timer of timers) clearTimeout(timer);
      window.removeEventListener("resize", onMove);
      window.removeEventListener("scroll", onMove, true);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active?.tutorial.id, active?.index]);

  useEffect(() => {
    if (!active) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); skip(); }
      else if (event.key === "ArrowRight") { event.preventDefault(); event.stopPropagation(); next(); }
      else if (event.key === "ArrowLeft") { event.preventDefault(); event.stopPropagation(); back(); }
    };
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active]);

  const step = active ? active.tutorial.steps[active.index] : null;
  const total = active ? active.tutorial.steps.length : 0;

  if (!active && !done) return null;
  return (
    <div class="learn-root">
      {active && step ? (
        <div
          class="learn-overlay"
          role="dialog"
          aria-modal="true"
          aria-label={`Tutorial: ${active.tutorial.title}`}
          onKeyDown={(event: KeyboardEvent) => { trapTab(event, event.currentTarget as HTMLElement); }}
        >
          {placement?.rect ? (
            <div
              class="learn-spot"
              aria-hidden="true"
              style={{
                left: `${placement.rect.left}px`,
                top: `${placement.rect.top}px`,
                width: `${placement.rect.width}px`,
                height: `${placement.rect.height}px`,
              }}
            />
          ) : null}
          <div
            class={`learn-bubble${placement?.above ? " is-above" : ""}${placement && !placement.rect ? " is-centered" : ""}`}
            style={placement ? { left: `${placement.left}px`, top: `${placement.top}px`, width: `${placement.width}px` } : undefined}
            aria-live="polite"
          >
            <div class="learn-bubble-head">
              <span class="learn-step-count">Step {active.index + 1} of {total}</span>
              <span class="learn-tutorial-name">{active.tutorial.title}</span>
            </div>
            <h3>{step.title}</h3>
            <p>{step.body}</p>
            {step.hint ? <p class="learn-hint"><Icon name="info" size={13} /> {step.hint}</p> : null}
            {placement && !placement.rect ? (
              <p class="learn-hint">This control is not on screen right now. The step still applies when you see it.</p>
            ) : null}
            <div class="learn-bubble-actions">
              <button type="button" class="learn-quiet" onClick={skip}>Skip tutorial</button>
              <span class="learn-spacer" />
              <button type="button" class="learn-back" onClick={back} disabled={active.index === 0}>Back</button>
              <button type="button" class="learn-next" ref={nextButton} onClick={next}>
                {active.index >= total - 1 ? "Finish" : "Next"}
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {done ? (
        <div
          class="learn-overlay"
          role="dialog"
          aria-modal="true"
          aria-label="Tutorial complete"
          onKeyDown={(event: KeyboardEvent) => { trapTab(event, event.currentTarget as HTMLElement); }}
        >
          <div class="learn-done">
            <span class="learn-done-mark"><Icon name="check" size={20} /></span>
            <h2>Tutorial complete</h2>
            <p>{done.title} is marked as finished. You can repeat it any time from the Learning Centre.</p>
            <div class="learn-bubble-actions">
              <button type="button" class="learn-quiet" onClick={() => markNotDone(done.id)}>Mark as not done</button>
              <span class="learn-spacer" />
              <button type="button" class="learn-next" onClick={() => { setDone(null); restoreStartFocus(); }}>Back to the list</button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
