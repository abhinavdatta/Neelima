// Phase 3S-4b-3: the web authoring consent surface.
// Only the Tauri command layer and event channel are stubbed; the real dialog
// is mounted. Every test drives an actual backend frame, so the assertions are
// about what the user would see — not about source shape.
import test from "node:test";
import assert from "node:assert/strict";
import esbuild from "esbuild";
import { JSDOM } from "jsdom";
import { mkdirSync, readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const uiDir = join(here, "..");
const repoDir = join(uiDir, "..");
const outdir = join(repoDir, ".tmp", "3s4b3", "author-web-test");
const outfile = join(outdir, "bundle.cjs");

let bundleMod = null;

const tauriStub = {
  name: "tauri-stub",
  setup(build) {
    build.onLoad({ filter: /[\\/]src[\\/]tauri\.tsx?$/ }, () => ({
      loader: "ts",
      contents: `
const g = globalThis;
g.__authorStub = g.__authorStub ?? { calls: [], listeners: [] };
export const cmd = new Proxy({}, {
  get: (_t, prop) => (...args) => {
    const name = String(prop);
    g.__authorStub.calls.push({ name, args });
    const handler = g.__authorStub[name];
    return handler ? handler(...args) : Promise.resolve(null);
  },
});
export const listen = (_name, handler) => {
  g.__authorStub.listeners.push(handler);
  return Promise.resolve(() => {
    g.__authorStub.listeners = g.__authorStub.listeners.filter((item) => item !== handler);
  });
};
`,
    }));
  },
};

const entry = `
import { options } from "preact";
options.debounceRendering = (fn) => fn();
export { SkillAuthorDialog } from "./src/components/SkillAuthorDialog.tsx";
export { h, render } from "preact";
`;

async function loadBundle() {
  if (bundleMod) return bundleMod;
  mkdirSync(outdir, { recursive: true });
  await esbuild.build({
    stdin: { contents: entry, resolveDir: uiDir, loader: "tsx" },
    bundle: true,
    format: "cjs",
    platform: "node",
    outfile,
    plugins: [tauriStub],
    logLevel: "silent",
  });
  const wrapper = { exports: {} };
  const require = (await import("node:module")).createRequire(outfile);
  new Function("module", "exports", "require", readFileSync(outfile, "utf8"))(
    wrapper,
    wrapper.exports,
    require,
  );
  bundleMod = wrapper.exports;
  return bundleMod;
}

async function withDom(fn) {
  const dom = new JSDOM("<!doctype html><div id='app'></div>", { url: "http://localhost" });
  const previous = {};
  for (const key of ["window", "document", "HTMLElement", "Element", "Node", "Event", "MouseEvent", "KeyboardEvent"]) {
    previous[key] = globalThis[key];
  }
  globalThis.window = dom.window;
  globalThis.document = dom.window.document;
  globalThis.HTMLElement = dom.window.HTMLElement;
  globalThis.Element = dom.window.Element;
  globalThis.Node = dom.window.Node;
  globalThis.Event = dom.window.Event;
  globalThis.MouseEvent = dom.window.MouseEvent;
  globalThis.KeyboardEvent = dom.window.KeyboardEvent;
  try {
    await fn(dom);
  } finally {
    Object.assign(globalThis, previous);
    dom.window.close();
  }
}

function stub() {
  globalThis.__authorStub = { calls: [], listeners: [] };
  return globalThis.__authorStub;
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

async function until(label, predicate, timeout = 4000) {
  const started = Date.now();
  let last;
  for (;;) {
    try {
      const value = predicate();
      if (value) return value;
    } catch (error) {
      last = error;
    }
    if (Date.now() - started > timeout) {
      throw new Error(`timed out waiting for ${label}${last ? `: ${last.message}` : ""}`);
    }
    await flush();
  }
}

const SERVER_ID = "0123456789abcdef0123456789abcdef";
const qa = (selector) => [...document.querySelectorAll(selector)];
const click = (el) => el.dispatchEvent(new window.MouseEvent("click", { bubbles: true }));
const input = (el, value) => {
  el.value = value;
  el.dispatchEvent(new window.Event("input", { bubbles: true }));
};
const change = (el, value) => {
  el.value = value;
  el.dispatchEvent(new window.Event("change", { bubbles: true }));
};
const button = (label) => qa("button").find((el) => el.textContent.trim() === label);
const emit = (payload) => {
  for (const handler of [...(globalThis.__authorStub?.listeners ?? [])]) handler({ payload });
};

const ADAPTERS = [
  {
    id: "chatgpt",
    name: "ChatGPT",
    url: "https://chatgpt.com/",
    built_in: true,
    allowed_domain: "chatgpt.com",
    selectors: { input: "#p", send_button: "#s", messages: "#m" },
    input: { kind: "contenteditable" },
    quiet_ms: 900,
    response_timeout_ms: 60000,
  },
];
const SETTINGS = {
  providers: { web: [{ id: "p1", adapter_id: "chatgpt", name: "Work chat" }], ollama: null, lmstudio: null },
};
const LOCAL_PROVIDERS = [{ id: "manual", label: "Manual relay (paste into a chat)" }];

async function renderDialog(props = {}) {
  const bundle = await loadBundle();
  const closed = { count: 0 };
  bundle.render(
    bundle.h(bundle.SkillAuthorDialog, {
      open: true,
      providers: LOCAL_PROVIDERS,
      mode: "coding",
      settings: SETTINGS,
      adapters: ADAPTERS,
      onClose: () => { closed.count += 1; },
      onCreated: () => {},
      ...props,
    }),
    document.getElementById("app"),
  );
  await until("listener ready", () => button("Generate draft") && button("Generate draft").disabled === false);
  return { bundle, closed };
}

const consentResult = (over = {}) => ({
  request_id: SERVER_ID,
  status: "awaiting_consent",
  provider: {
    profile_id: "p1",
    name: "Work chat",
    url: "https://chatgpt.com/",
    adapter: "ChatGPT",
  },
  prompt: "EXACT PROMPT: return a JSON skill draft.",
  new_chat: true,
  requires_acknowledgement: false,
  consent_expires_in_ms: 300000,
  ...over,
});

async function startWeb(over = {}, props = {}) {
  const s = stub();
  s.skillAuthorStart = async () => consentResult(over);
  s.skillAuthorAcknowledge = async () => null;
  s.skillAuthorConfirm = async () => ({
    request_id: SERVER_ID,
    status: "started",
    provider: consentResult().provider,
    prompt: consentResult().prompt,
  });
  s.skillAuthorCancel = async () => null;
  s.providersLogin = async () => null;
  const rendered = await renderDialog(props);
  change(qa("select[aria-label='Authoring provider']")[0], "web:p1");
  input(qa(".skill-author textarea")[0], "Help me review a diff");
  click(button("Generate draft"));
  await until("consent panel", () => qa("textarea[aria-label='Exact prompt to send']").length === 1);
  return { s, ...rendered };
}

test("web authoring is not offered outside Coding, and says why", async () => {
  await withDom(async () => {
    const s = stub();
    await renderDialog({ mode: "study" });
    const options = qa("select[aria-label='Authoring provider'] option").map((el) => el.value);
    assert.deepEqual(options, ["manual"], "no web profile may be offered in Study mode");
    assert.match(qa(".skill-editor-create")[0].textContent, /Coding mode only/);
    assert.equal(s.calls.length, 0);
  });
});

test("local and manual authoring stay available in every mode", async () => {
  await withDom(async () => {
    for (const mode of ["none", "study", "coding"]) {
      stub();
      await renderDialog({ mode });
      const options = qa("select[aria-label='Authoring provider'] option").map((el) => el.value);
      assert.equal(options.includes("manual"), true, `manual must stay available in ${mode}`);
      if (mode !== "coding") {
        assert.deepEqual(options, ["manual"], `no web profile may be offered in ${mode}`);
      } else {
        assert.deepEqual(options, ["manual", "web:p1"], "Coding offers the configured web profile");
      }
      assert.equal(button("Generate draft").disabled, false);
    }
  });
});

test("the consent step shows the exact server prompt and confirms only on approval", async () => {
  await withDom(async () => {
    const { s } = await startWeb();
    const start = s.calls.find((call) => call.name === "skillAuthorStart");
    assert.equal(start.args[1], "web:p1", "the profile id is the only provider input");
    assert.equal(start.args.length, 2, "the client never supplies a request ID");

    assert.equal(qa("textarea[aria-label='Exact prompt to send']")[0].value, consentResult().prompt);
    assert.match(qa(".skill-author-consent")[0].textContent, /Work chat/);
    assert.match(qa(".skill-author-consent")[0].textContent, /Approving sends this exact prompt once/);
    assert.equal(s.calls.filter((call) => call.name === "skillAuthorConfirm").length, 0, "nothing is sent before approval");
    assert.equal(s.calls.filter((call) => call.name === "skillAuthorAcknowledge").length, 0);

    click(button("Approve and send"));
    await until("confirm call", () => s.calls.some((call) => call.name === "skillAuthorConfirm"));
    assert.equal(s.calls.find((call) => call.name === "skillAuthorConfirm").args[0], SERVER_ID);
    assert.equal(s.calls.filter((call) => call.name === "skillLocalCreate").length, 0);
  });
});

test("a new-chat failure requires a fresh acknowledgement before approval", async () => {
  await withDom(async () => {
    const { s } = await startWeb({ new_chat: false, requires_acknowledgement: true });
    const approve = () => button("Approve and send");
    assert.equal(approve().disabled, true, "the current-conversation acknowledgement is mandatory");
    assert.equal(qa("input[aria-label='Use my current provider conversation']").length, 1);

    const box = qa("input[aria-label='Use my current provider conversation']")[0];
    click(box);
    await until("ack enabled", () => approve().disabled === false);
    click(approve());
    await until("ack call", () => s.calls.some((call) => call.name === "skillAuthorAcknowledge"));
    const order = s.calls.map((call) => call.name).filter((name) => name.startsWith("skillAuthor"));
    assert.deepEqual(order, ["skillAuthorStart", "skillAuthorAcknowledge", "skillAuthorConfirm"]);
  });
});

test("an uninterpretable new-chat result returns to consent with the acknowledgement reset", async () => {
  await withDom(async () => {
    const { s } = await startWeb({ new_chat: false, requires_acknowledgement: true });
    click(qa("input[aria-label='Use my current provider conversation']")[0]);
    await until("ack enabled", () => button("Approve and send").disabled === false);

    emit({
      kind: "skill-authoring",
      request_id: SERVER_ID,
      status: "consent_required",
      reason: "new_chat_failed",
      requires_acknowledgement: true,
      consent_expires_in_ms: 300000,
    });
    await until("ack reset", () => button("Approve and send").disabled === true);
    assert.match(qa("[role='alert']")[0].textContent, /could not start a new provider chat/);
    assert.equal(s.calls.filter((call) => call.name === "skillAuthorAcknowledge").length, 0);
    assert.equal(s.calls.filter((call) => call.name === "skillAuthorConfirm").length, 0);
  });
});

test("an expired consent is shown as expired and cannot be approved afterwards", async () => {
  await withDom(async () => {
    const { s } = await startWeb();
    emit({ kind: "skill-authoring", request_id: SERVER_ID, status: "expired" });
    await until("outcome", () => qa("[role='status']").some((el) => /Consent expired/.test(el.textContent)));
    assert.match(document.body.textContent, /Nothing was sent/);
    assert.equal(button("Approve and send"), undefined);
    assert.equal(s.calls.filter((call) => call.name === "skillAuthorConfirm").length, 0);

    // A late frame for the settled request must not reopen the dialog.
    emit({
      kind: "skill-authoring",
      request_id: SERVER_ID,
      status: "done",
      draft: { files: { "SKILL.md": "---\nname: Late\n---\n" }, name: "Late", description: "" },
    });
    await flush();
    assert.equal(qa("textarea[aria-label='Review SKILL.md']").length, 0);
  });
});

test("a committed cancellation is reported as possibly transmitted", async () => {
  await withDom(async () => {
    const { s } = await startWeb();
    click(button("Approve and send"));
    await until("confirm call", () => s.calls.some((call) => call.name === "skillAuthorConfirm"));
    emit({ kind: "skill-authoring", request_id: SERVER_ID, status: "submitted", confirmed: true, provider: "Work chat" });
    await until("submitted", () => /Waiting for the reply/.test(document.body.textContent));
    assert.equal(button("Cancel request") !== undefined, true, "running keeps an explicit cancel");

    emit({ kind: "skill-authoring", request_id: SERVER_ID, status: "cancelled", committed: true });
    await until("committed cancel", () => /Cancelled after sending started/.test(document.body.textContent));
    assert.match(document.body.textContent, /may already have reached/);
    assert.doesNotMatch(document.body.textContent, /Nothing was sent/);
  });
});

test("an unconfirmed submission is not shown as a successful send", async () => {
  await withDom(async () => {
    const s = await startWeb();
    click(button("Approve and send"));
    await until("confirm call", () => s.s.calls.some((call) => call.name === "skillAuthorConfirm"));
    emit({ kind: "skill-authoring", request_id: SERVER_ID, status: "submitted", confirmed: false, provider: "Work chat" });
    await until("unconfirmed", () => /delivery not confirmed/.test(document.body.textContent));
    assert.match(document.body.textContent, /will not resend/i);
  });
});

test("login-required offers a user-controlled handoff for the same provider", async () => {
  await withDom(async () => {
    const { s } = await startWeb();
    emit({ kind: "skill-authoring", request_id: SERVER_ID, status: "login_required", message: "sign in first" });
    await until("login outcome", () => button("Open provider sign-in") !== undefined);
    assert.match(document.body.textContent, /Sign-in required/);
    click(button("Open provider sign-in"));
    await until("login call", () => s.calls.some((call) => call.name === "providersLogin"));
    assert.equal(s.calls.find((call) => call.name === "providersLogin").args[0], "p1");
  });
});

test("a duplicate approval click cannot start two confirmations", async () => {
  await withDom(async () => {
    const s = stub();
    let resolveConfirm;
    s.skillAuthorStart = async () => consentResult();
    s.skillAuthorConfirm = () => new Promise((resolve) => { resolveConfirm = resolve; });
    await renderDialog();
    change(qa("select[aria-label='Authoring provider']")[0], "web:p1");
    input(qa(".skill-author textarea")[0], "Help me review a diff");
    click(button("Generate draft"));
    await until("consent panel", () => qa("textarea[aria-label='Exact prompt to send']").length === 1);

    const approve = button("Approve and send");
    click(approve);
    click(approve);
    await flush();
    assert.equal(s.calls.filter((call) => call.name === "skillAuthorConfirm").length, 1);
    resolveConfirm({ request_id: SERVER_ID, status: "started", provider: consentResult().provider, prompt: consentResult().prompt });
    await flush();
  });
});

test("a frame that arrives during confirm is not overwritten by the command response", async () => {
  await withDom(async () => {
    const s = stub();
    let resolveConfirm;
    s.skillAuthorStart = async () => consentResult();
    s.skillAuthorConfirm = () => new Promise((resolve) => { resolveConfirm = resolve; });
    await renderDialog();
    change(qa("select[aria-label='Authoring provider']")[0], "web:p1");
    input(qa(".skill-author textarea")[0], "Help me review a diff");
    click(button("Generate draft"));
    await until("consent panel", () => qa("textarea[aria-label='Exact prompt to send']").length === 1);

    click(button("Approve and send"));
    await until("confirm call", () => s.calls.some((call) => call.name === "skillAuthorConfirm"));
    emit({ kind: "skill-authoring", request_id: SERVER_ID, status: "submitted", confirmed: true, provider: "Work chat" });
    await until("submitted state", () => /Waiting for the reply/.test(document.body.textContent));

    resolveConfirm({ request_id: SERVER_ID, status: "started", provider: consentResult().provider, prompt: consentResult().prompt });
    await flush();
    assert.match(document.body.textContent, /Waiting for the reply/);
    assert.doesNotMatch(document.body.textContent, /Starting the approved request/);
  });
});

test("closing while running warns and cancels through the backend", async () => {
  await withDom(async () => {
    const { s } = await startWeb();
    click(button("Approve and send"));
    await until("confirm call", () => s.calls.some((call) => call.name === "skillAuthorConfirm"));
    emit({ kind: "skill-authoring", request_id: SERVER_ID, status: "submitting", provider: "Work chat" });
    await until("running", () => /Sending the approved prompt/.test(document.body.textContent));

    click(button("Cancel request"));
    await until("confirm dialog", () => qa(".confirm-actions").length === 1);
    assert.match(document.body.textContent, /may already have reached the provider/);
    const confirmButton = [...qa(".confirm-actions button")].find((el) => el.textContent.trim() === "Cancel request");
    click(confirmButton);
    await until("cancel call", () => s.calls.some((call) => call.name === "skillAuthorCancel"));
    assert.equal(s.calls.find((call) => call.name === "skillAuthorCancel").args[0], SERVER_ID);
  });
});

test("closing the parent Settings surface releases a pending request", async () => {
  await withDom(async () => {
    const { s, bundle } = await startWeb();
    bundle.render(
      bundle.h(bundle.SkillAuthorDialog, {
        open: false,
        providers: LOCAL_PROVIDERS,
        mode: "coding",
        settings: SETTINGS,
        adapters: ADAPTERS,
        onClose: () => {},
        onCreated: () => {},
      }),
      document.getElementById("app"),
    );
    await until("cancel call", () => s.calls.some((call) => call.name === "skillAuthorCancel"));
    assert.equal(s.calls.find((call) => call.name === "skillAuthorCancel").args[0], SERVER_ID);
    assert.equal(s.calls.filter((call) => call.name === "skillAuthorConfirm").length, 0);
  });
});

test("a provider error after sending is not presented as unsent", async () => {
  await withDom(async () => {
    const { s } = await startWeb();
    click(button("Approve and send"));
    await until("confirm call", () => s.calls.some((call) => call.name === "skillAuthorConfirm"));
    emit({ kind: "skill-authoring", request_id: SERVER_ID, status: "error", message: "provider did not accept the prompt: bridge closed" });
    await until("error outcome", () => qa("[role='alert']").some((el) => /bridge closed/.test(el.textContent)));
    assert.match(document.body.textContent, /may still have received it/);
    assert.match(document.body.textContent, /will not resend/);
  });
});
