// 3R-2 — startup lifecycle: subscribe before the boot read, queue events that
// arrive while it is in flight, replay them once, never shed a critical frame
// for display traffic, and let a failed boot retry without a second listener.
// The source-contract checks at the end pin the App wiring, because the point
// of the gate is the ORDER of two calls that are otherwise easy to swap back.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { createBootController, createBootGate, isCriticalBootEvent } from "../src/boot.ts";

const here = dirname(fileURLToPath(import.meta.url));

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function controller(overrides = {}) {
  const order = [];
  const calls = { subscribe: 0, load: 0, apply: 0, error: 0, dispatch: 0 };
  let handler = null;
  let unsubscribeCount = 0;
  const load = deferred();
  const deps = {
    subscribe: async (h) => {
      calls.subscribe += 1;
      handler = h;
      order.push("subscribe");
      return () => {
        unsubscribeCount += 1;
        order.push("unsubscribe");
      };
    },
    load: () => {
      calls.load += 1;
      order.push("load");
      return load.promise;
    },
    apply: (state) => {
      calls.apply += 1;
      order.push(`apply:${state}`);
    },
    dispatch: (payload) => {
      calls.dispatch += 1;
      order.push(`dispatch:${JSON.stringify(payload)}`);
    },
    onError: (error) => {
      calls.error += 1;
      order.push(`error:${String(error)}`);
    },
    onSubscribed: () => order.push("subscribed"),
    ...overrides,
  };
  const boot = createBootController(deps);
  return { boot, order, calls, load, emit: (payload) => handler(payload), unsubscribeCount: () => unsubscribeCount };
}

test("subscription exists before the boot read starts", async () => {
  const { boot, order, load } = controller();
  const starting = boot.start();
  await Promise.resolve();
  await Promise.resolve();
  assert.deepEqual(order, ["subscribe", "subscribed", "load"]);
  load.resolve("state");
  await starting;
  assert.deepEqual(order, ["subscribe", "subscribed", "load", "apply:state"]);
});

test("events that arrive during the read are replayed in order, exactly once, after apply", async () => {
  const { boot, order, load, emit, calls } = controller();
  const starting = boot.start();
  await Promise.resolve();
  await Promise.resolve();
  emit({ id: 1 });
  emit({ id: 2 });
  assert.deepEqual(order, ["subscribe", "subscribed", "load"], "nothing dispatches before the state is applied");
  load.resolve("ready");
  await starting;
  assert.deepEqual(order, ["subscribe", "subscribed", "load", "apply:ready", 'dispatch:{"id":1}', 'dispatch:{"id":2}']);
  emit({ id: 3 });
  assert.equal(calls.dispatch, 3);
  assert.deepEqual(order.at(-1), 'dispatch:{"id":3}');
});

test("flush is idempotent: a second flush cannot deliver the queue twice", () => {
  const seen = [];
  const gate = createBootGate((payload) => seen.push(payload));
  gate.receive("a");
  gate.flush();
  gate.flush();
  assert.deepEqual(seen, ["a"]);
  assert.equal(gate.pending(), 0);
  assert.equal(gate.ready(), true);
});

test("the buffer is bounded and evicts the oldest non-critical frame", () => {
  const seen = [];
  const gate = createBootGate((payload) => seen.push(payload), 3);
  for (let i = 0; i < 6; i += 1) gate.receive({ kind: "assistant-stream", i });
  assert.equal(gate.pending(), 3);
  gate.flush();
  assert.deepEqual(seen.map((f) => f.i), [3, 4, 5]);
  assert.equal(gate.dropped(), 3);
});

test("a burst of stream frames never pushes out an approval request", () => {
  const seen = [];
  const gate = createBootGate((payload) => seen.push(payload), 4);
  gate.receive({ kind: "approval-request", id: "call-1" });
  for (let i = 0; i < 200; i += 1) gate.receive({ kind: "assistant-stream", i });
  gate.receive({ kind: "agent-state", state: "waiting" });
  gate.flush();
  const kinds = seen.map((f) => f.kind);
  assert.equal(kinds.filter((k) => k === "approval-request").length, 1);
  assert.ok(kinds.includes("agent-state"));
  assert.equal(seen.length, 4);
  // The critical frame keeps its position: it was queued first and survived.
  assert.equal(seen[0].kind, "approval-request");
});

test("display kinds are not critical; approval, agent-state and transcript are", () => {
  for (const kind of ["approval-request", "agent-state", "transcript"]) {
    assert.equal(isCriticalBootEvent({ kind }), true, kind);
  }
  for (const kind of ["assistant-stream", "assistant-partial", "term-data", "notify", "adapters-reloaded", "provider-login-state"]) {
    assert.equal(isCriticalBootEvent({ kind }), false, kind);
  }
  assert.equal(isCriticalBootEvent(null), false);
  assert.equal(isCriticalBootEvent({}), false);
});

test("a queue made entirely of critical frames sheds the oldest and counts it", () => {
  const seen = [];
  const gate = createBootGate((payload) => seen.push(payload), 2);
  gate.receive({ kind: "transcript", id: 1 });
  gate.receive({ kind: "transcript", id: 2 });
  gate.receive({ kind: "transcript", id: 3 });
  assert.equal(gate.dropped(), 1);
  gate.flush();
  assert.deepEqual(seen.map((f) => f.id), [2, 3]);
});

test("a failed read discards its queued frames, then retry re-reads and applies without a second listener", async () => {
  const order = [];
  const calls = { subscribe: 0, load: 0, apply: 0 };
  let handler = null;
  let attempt = 0;
  const boot = createBootController({
    subscribe: async (h) => {
      calls.subscribe += 1;
      handler = h;
      return () => order.push("unsubscribe");
    },
    load: async () => {
      calls.load += 1;
      attempt += 1;
      if (attempt === 1) {
        handler({ kind: "transcript", id: "from-failed-attempt" });
        throw new Error("boot read failed");
      }
      return "ready";
    },
    apply: (state) => {
      calls.apply += 1;
      order.push(`apply:${state}`);
    },
    dispatch: (payload) => order.push(`dispatch:${payload.id}`),
    onError: (error) => order.push(`error:${String(error)}`),
  });
  await boot.start();
  assert.deepEqual(order, ["error:Error: boot read failed"], "frames from the failed attempt are never replayed");
  assert.equal(calls.subscribe, 1);
  assert.equal(calls.apply, 0);
  assert.equal(boot.state().attempts, 1);
  assert.equal(boot.state().subscribed, true);

  await boot.retry();
  assert.equal(calls.subscribe, 1, "retry must reuse the existing subscription");
  assert.equal(calls.load, 2);
  assert.equal(calls.apply, 1);
  assert.equal(boot.state().attempts, 2);
  assert.ok(order.includes("apply:ready"));
  assert.equal(order.some((entry) => String(entry).includes("from-failed-attempt")), false);
});

test("frames emitted during a retry are queued and replayed after that retry applies", async () => {
  const order = [];
  let handler = null;
  let attempt = 0;
  let release = null;
  const boot = createBootController({
    subscribe: async (h) => {
      handler = h;
      return () => {};
    },
    load: () => {
      attempt += 1;
      if (attempt === 1) return Promise.reject(new Error("first read failed"));
      return new Promise((resolve) => {
        release = resolve;
      });
    },
    apply: (state) => order.push(`apply:${state}`),
    dispatch: (payload) => order.push(`dispatch:${payload.id}`),
    onError: () => order.push("error"),
  });
  await boot.start();
  const retrying = boot.retry();
  await Promise.resolve();
  await Promise.resolve();
  handler({ kind: "transcript", id: "during-retry" });
  assert.equal(order.some((entry) => String(entry).includes("during-retry")), false, "queued, not applied to empty state");
  release("ready");
  await retrying;
  assert.deepEqual(order.slice(-2), ["apply:ready", "dispatch:during-retry"]);
});

test("a subscription failure loads nothing, and retry subscribes again", async () => {
  const order = [];
  let attempts = 0;
  const boot = createBootController({
    subscribe: async () => {
      attempts += 1;
      if (attempts === 1) throw new Error("channel unavailable");
      return () => order.push("unsubscribe");
    },
    load: async () => {
      order.push("load");
      return "state";
    },
    apply: (state) => order.push(`apply:${state}`),
    dispatch: () => {},
    onError: (error) => order.push(`error:${String(error)}`),
  });
  await boot.start();
  assert.deepEqual(order, ["error:Error: channel unavailable"]);
  await boot.retry();
  assert.equal(attempts, 2);
  assert.deepEqual(order, ["error:Error: channel unavailable", "load", "apply:state"]);
});

test("dispose unsubscribes once and retry after dispose is a no-op", async () => {
  let handler = null;
  let unsubscribed = 0;
  let loads = 0;
  const deps = {
    subscribe: async (h) => {
      handler = h;
      return () => {
        unsubscribed += 1;
      };
    },
    load: async () => {
      loads += 1;
      return "state";
    },
    apply: () => {},
    dispatch: () => {},
    onError: () => {},
  };
  const boot = createBootController(deps);
  await boot.start();
  assert.equal(typeof handler, "function");
  boot.dispose();
  boot.dispose();
  assert.equal(unsubscribed, 1);
  await boot.retry();
  assert.equal(loads, 1, "retry after dispose must not read");
});

test("App subscribes before the boot read, boots through the controller, and surfaces a retryable failure", () => {
  const app = readFileSync(join(here, "..", "src", "App.tsx"), "utf8");
  const subscribeAt = app.indexOf('subscribe: (handler) => listen("evt"');
  const bootAt = app.indexOf("load: () => cmd.boot()");
  assert.ok(subscribeAt > -1, "App must subscribe to evt through the boot controller");
  assert.ok(bootAt > -1, "App must load startup state through cmd.boot()");
  assert.ok(subscribeAt < bootAt, "the subscription must be declared before the boot read");
  for (const legacy of ["await cmd.settingsGet()", "await cmd.workspaceUse(active.id)"]) {
    assert.equal(app.includes(legacy), false, `App must not run the old startup step: ${legacy}`);
  }
  assert.match(app, /<BootFailure\s/, "App must render the boot failure surface");
  assert.match(app, /bootRef\.current\?\.retry\(\)/, "the failure surface must retry through the controller");
  assert.match(app, /controller\.dispose\(\)/, "unmount must dispose the controller (one unsubscribe)");
});

test("the theme effect yields to the Rust pre-seed until settings exist", () => {
  const app = readFileSync(join(here, "..", "src", "App.tsx"), "utf8");
  // The pre-seed paints the saved theme at document-start. A `?? "dark"` here
  // would overwrite a saved light profile with the default for one frame,
  // reintroducing the flash the seed prevents.
  assert.equal(app.includes('s.settings?.theme ?? "dark"'), false, "App must not default the theme before settings load");
  assert.match(app, /const requested = s\.settings\?\.theme;\n\s*\/\/[\s\S]{0,320}if \(!requested\) return;/, "the theme effect must no-op until settings exist");
});
