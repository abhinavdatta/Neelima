// 3R-2 startup lifecycle.
//
// Ordering rules this module exists to enforce, both of which the old shell
// broke:
//
//  1. Subscribe to the event channel BEFORE the startup read. Previously
//     `listen("evt")` was the last step of the mount effect, so anything the
//     backend emitted while settings/workspaces/providers were being fetched
//     was delivered to nobody.
//  2. Hold events that arrive while the read is in flight and replay them once,
//     in order, after the shell has applied the boot state — otherwise an event
//     that arrives early would be handled against un-hydrated state.
//
// The buffer is bounded, but bounded does not mean "shed the newest": a burst
// of display updates (assistant stream chunks) must never push out an approval
// request. `isCriticalBootEvent` names the frames that survive eviction; every
// other kind is either informational or superseded by a later frame, and the
// kinds that matter for correctness are re-read from the backend anyway.
//
// Boot is retryable (3R-2 follow-up): a failed read leaves the channel
// subscribed (never two `listen` registrations), discards the frames from the
// failed attempt, and re-reads state on retry.

export interface BootGate {
  /** Called for every event frame; queues until `flush()`, dispatches after. */
  receive: (payload: any) => void;
  /** Apply queued events in order and switch to live delivery. Idempotent. */
  flush: () => void;
  /**
   * Give up on buffering without dispatching. Used when boot failed: there is
   * no hydrated shell for those events to belong to, and holding the channel
   * closed would wedge every later event too.
   */
  abandon: () => void;
  pending: () => number;
  ready: () => boolean;
  /** Frames shed to keep the buffer bounded. */
  dropped: () => number;
}

/**
 * Kinds that must never be evicted to make room for display traffic.
 *
 * `approval-request` is the only frame whose loss can leave a running task
 * unable to proceed (nothing else tells the shell a decision is pending).
 * `agent-state` is the task status the whole chat surface reads, and
 * `transcript` is durable conversation content. Stream deltas, provider
 * notices and adapter notices are either superseded by later frames or
 * re-read by their handlers.
 */
export const CRITICAL_EVENT_KINDS: ReadonlySet<string> = new Set([
  "approval-request",
  "agent-state",
  "transcript",
]);

export function isCriticalBootEvent(payload: any): boolean {
  return !!payload && typeof payload.kind === "string" && CRITICAL_EVENT_KINDS.has(payload.kind);
}

export function createBootGate(
  dispatch: (payload: any) => void,
  limit = 128,
  isCritical: (payload: any) => boolean = isCriticalBootEvent,
): BootGate {
  let live = false;
  let queued: any[] = [];
  let dropped = 0;
  return {
    receive(payload) {
      if (live) {
        dispatch(payload);
        return;
      }
      queued.push(payload);
      while (queued.length > limit) {
        // Evict the oldest non-critical frame first; only a queue that is
        // entirely critical can lose a critical frame.
        const index = queued.findIndex((frame) => !isCritical(frame));
        queued.splice(index === -1 ? 0 : index, 1);
        dropped += 1;
      }
    },
    flush() {
      if (live) return;
      live = true;
      const replay = queued;
      queued = [];
      for (const payload of replay) dispatch(payload);
    },
    abandon() {
      live = true;
      queued = [];
    },
    pending: () => queued.length,
    ready: () => live,
    dropped: () => dropped,
  };
}

export interface BootControllerDeps<S> {
  /** Must resolve to an unsubscribe function. Called at most once per start. */
  subscribe: (handler: (payload: any) => void) => Promise<() => void>;
  /** Re-reads startup state; called once per attempt (initial + each retry). */
  load: () => Promise<S>;
  /** Applies a successful read. */
  apply: (state: S) => void;
  /** Live/queued event dispatch. */
  dispatch: (payload: any) => void;
  onError: (error: unknown) => void;
  /** Called as soon as the subscription exists, so callers can dispose early. */
  onSubscribed?: (unsubscribe: () => void) => void;
}

export interface BootController<S> {
  /** Subscribe (once), then read and apply. Safe to call more than once. */
  start: () => Promise<void>;
  /** Re-read after a failed attempt without registering a second listener. */
  retry: () => Promise<void>;
  dispose: () => void;
  /** Whether the channel is live, how many attempts ran, and buffer counters. */
  state: () => { subscribed: boolean; attempts: number; pending: number; dropped: number };
}

export function createBootController<S>(deps: BootControllerDeps<S>): BootController<S> {
  let gate: BootGate | null = null;
  let unsubscribe: (() => void) | null = null;
  let disposed = false;
  let starting: Promise<void> | null = null;
  let attempts = 0;

  async function ensureSubscribed(): Promise<boolean> {
    if (unsubscribe) return true;
    if (disposed) return false;
    try {
      const off = await deps.subscribe((payload) => gate?.receive(payload));
      if (disposed) {
        off();
        return false;
      }
      unsubscribe = off;
      deps.onSubscribed?.(off);
      return true;
    } catch (error) {
      deps.onError(error);
      return false;
    }
  }

  async function attempt(): Promise<void> {
    if (disposed) return;
    // A fresh gate per attempt: frames from the failed attempt are gone, and
    // frames that arrive during this read are queued for this attempt only.
    gate = createBootGate(deps.dispatch);
    attempts += 1;
    try {
      const state = await deps.load();
      if (disposed) return;
      deps.apply(state);
      gate.flush();
    } catch (error) {
      if (disposed) return;
      gate.abandon();
      // Nothing can be replayed onto a shell that never hydrated. Frames that
      // arrive before a retry are ignored rather than applied to empty state;
      // the retry's read is authoritative.
      gate = null;
      deps.onError(error);
    }
  }

  async function start(): Promise<void> {
    if (starting) return starting;
    starting = (async () => {
      if (!(await ensureSubscribed())) return;
      await attempt();
    })();
    return starting;
  }

  return {
    start,
    async retry() {
      if (disposed) return;
      // Allow a new attempt even if the previous start resolved as a no-op.
      starting = null;
      if (!unsubscribe) {
        await start();
        return;
      }
      await attempt();
    },
    dispose() {
      disposed = true;
      gate = null;
      const off = unsubscribe;
      unsubscribe = null;
      if (off) off();
    },
    state: () => ({
      subscribed: !!unsubscribe,
      attempts,
      pending: gate ? gate.pending() : 0,
      dropped: gate ? gate.dropped() : 0,
    }),
  };
}
