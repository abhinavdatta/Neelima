// Mobile Study Mode: touch navigation, conversation continuity, reader actions,
// notes, practice, focus timer and Study Settings. These tests run the real
// Preact components in jsdom with only the Tauri command layer stubbed. They
// verify the web layer, not a native Android or iOS build.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, mkdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import esbuild from "esbuild";
import { JSDOM } from "jsdom";

const here = dirname(fileURLToPath(import.meta.url));
const uiDir = join(here, "..");
const outdir = join(uiDir, "..", ".tmp", "study-mobile-test");
const outfile = join(outdir, "bundle.cjs");

const tauriStub = {
  name: "tauri-stub",
  setup(build) {
    build.onLoad({ filter: /[\\/]src[\\/]tauri\.tsx?$/ }, () => ({
      loader: "ts",
      contents: `
const g = globalThis;
g.__studyStub = g.__studyStub ?? {};
export const cmd = new Proxy({}, {
  get: (_t, prop) => (...args) => {
    const name = String(prop);
    g.__studyStub.calls.push({ name, args });
    if (name === "providersList") return Promise.resolve(g.__studyStub.providers);
    if (name === "studyAsk") {
      g.__studyStub.askCalls.push(args[0]);
      if (g.__studyStub.holdAsk) {
        return new Promise((resolve, reject) => {
          g.__studyStub.finishAsk = resolve;
          g.__studyStub.failAsk = () => reject(new Error("stopped"));
        });
      }
      return Promise.resolve(g.__studyStub.askResult ?? "Mock answer");
    }
    if (name === "studyStop") {
      g.__studyStub.stopCalls += 1;
      if (g.__studyStub.failAsk) g.__studyStub.failAsk();
      return Promise.resolve();
    }
    return Promise.resolve(null);
  },
});
export const listen = () => Promise.resolve(() => {});
`,
    }));
    // The reader pages are drawn with pdfjs; the mobile layout tests only need
    // the page/zoom controls, so the canvas component is replaced here.
    build.onLoad({ filter: /[\\/]study[\\/]PdfReader\.tsx$/ }, () => ({
      loader: "tsx",
      contents: `export function PdfReader({ page }: { page: number }) { return <div data-testid="pdf-page">page {page}</div>; }`,
    }));
  },
};

const entry = `
import { options } from "preact";
options.debounceRendering = (fn) => fn();
export { StudyMode } from "./src/components/StudyMode.tsx";
export { SettingsModal } from "./src/components/SettingsModal.tsx";
export { getState, setState } from "./src/store.ts";
export { h, render } from "preact";
`;

const dom = new JSDOM("<!doctype html><html><body></body></html>", {
  pretendToBeVisual: true,
  url: "http://localhost/",
});
const previous = {};
for (const name of [
  "document", "window", "localStorage", "CustomEvent", "Event", "KeyboardEvent", "MouseEvent",
  "Node", "Element", "HTMLElement", "HTMLButtonElement", "HTMLInputElement", "HTMLTextAreaElement",
  "getComputedStyle", "requestAnimationFrame", "cancelAnimationFrame",
]) {
  try {
    previous[name] = globalThis[name];
    globalThis[name] = dom.window[name];
  } catch {
    previous[name] = undefined;
  }
}
globalThis.window = dom.window;
// jsdom has no layout engine, so scrollTop normally clamps to zero. Keep a
// simple stored value to test that the mobile chat restores its position.
const scrollTops = new WeakMap();
Object.defineProperty(dom.window.HTMLElement.prototype, "scrollTop", {
  configurable: true,
  get() { return scrollTops.get(this) ?? 0; },
  set(value) { scrollTops.set(this, Number.isFinite(Number(value)) ? Number(value) : 0); },
});

mkdirSync(outdir, { recursive: true });
await esbuild.build({
  stdin: { contents: entry, loader: "js", resolveDir: uiDir },
  absWorkingDir: uiDir,
  tsconfig: join(uiDir, "tsconfig.json"),
  bundle: true,
  format: "cjs",
  platform: "node",
  outfile,
  loader: { ".css": "empty" },
  plugins: [tauriStub],
  define: { "process.env.NODE_ENV": '"test"' },
  logLevel: "silent",
});
const bundle = createRequire(import.meta.url)(outfile);

// jsdom timers (the focus clock interval) would otherwise keep the test
// process alive after the last test. Closing the window clears them.
test.after(() => {
  try { dom.window.close(); } catch { /* already closed */ }
});

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const until = async (desc, cond, timeoutMs = 6000) => {
    const started = Date.now();
    let last;
    while (Date.now() - started < timeoutMs) {
      try {
        await cond();
        return;
      } catch (error) {
        last = error;
      }
      await sleep(15);
    }
    throw new Error(`condition not met: ${desc}${last ? ` — ${String(last)}` : ""}`);
  };

const q = (selector, root = globalThis.document) => root.querySelector(selector);
const qa = (selector, root = globalThis.document) => [...root.querySelectorAll(selector)];
const click = (element) => {
  assert.ok(element, "target element exists");
  element.dispatchEvent(new globalThis.window.MouseEvent("click", { bubbles: true, cancelable: true, view: globalThis.window }));
};
const byText = (root, label, selector = "button") =>
  qa(selector, root).find((el) => (el.textContent || "").replace(/\s+/g, " ").trim() === label);
const byAria = (root, label, selector = "button") =>
  qa(selector, root).find((el) => el.getAttribute("aria-label") === label);
const typeInto = (element, value) => {
  assert.ok(element, "input exists");
  element.value = value;
  element.dispatchEvent(new globalThis.window.Event("input", { bubbles: true }));
};
const submit = (form) => form.dispatchEvent(new globalThis.window.Event("submit", { bubbles: true, cancelable: true }));
const stored = () => JSON.parse(globalThis.localStorage.getItem("neelima.study.v1"));
const roots = [];

function resetStub(overrides = {}) {
  globalThis.__studyStub = {
    calls: [],
    askCalls: [],
    stopCalls: 0,
    providers: {
      api: [],
      ollama: { url: "http://localhost:11434", model: "llama3", num_ctx: 8192, temperature: 0.7, timeout_secs: 600 },
      lmstudio: { url: "http://localhost:1234", model: null, timeout_secs: 600 },
    },
    askResult: "Mock answer",
    holdAsk: false,
    finishAsk: null,
    failAsk: null,
    ...overrides,
  };
}

function seedData() {
  const now = Date.now();
  return {
    version: 1,
    subjects: [
      { id: "s1", name: "Anatomy", color: "#14a866", createdAt: now - 9000 },
      { id: "s2", name: "Physics", color: "#536ba8", createdAt: now - 8000 },
    ],
    documents: [
      { id: "d1", subjectId: "s1", title: "Heart Notes", text: "The heart has four chambers.\n\nBlood flows through the valves.", addedAt: now - 7000, kind: "text", pages: 0, notes: "Old note" },
      { id: "d2", subjectId: "s2", title: "Physics PDF", text: "Motion in one dimension.", addedAt: now - 6000, kind: "pdf", pages: 3, notes: "" },
    ],
    cards: [
      { id: "c1", subjectId: "s1", documentId: "d1", kind: "card", front: "What pumps blood?", back: "The heart.", createdAt: now - 5000, box: 0, dueAt: now - 1000, reviews: 0, lastReviewedAt: null },
      { id: "c2", subjectId: "s2", documentId: "d2", kind: "question", front: "Define velocity", back: "Speed with direction.", createdAt: now - 4000, box: 0, dueAt: now - 1000, reviews: 0, lastReviewedAt: null },
    ],
    sessions: [
      { id: "sess1", subjectId: "s1", kind: "focus", startedAt: now - 900_000, endedAt: now - 300_000, seconds: 600, notes: "Read chapter 1" },
    ],
    conversations: [
      {
        id: "chat1",
        title: "Heart basics",
        subjectId: "s1",
        documentId: "d1",
        createdAt: now - 3000,
        updatedAt: now - 2000,
        messages: [
          { id: "m1", role: "user", text: "Explain the heart", at: now - 3000 },
          { id: "m2", role: "assistant", text: "The heart pumps blood.", at: now - 2000 },
        ],
      },
    ],
    timer: { startedAt: null, accumulatedSeconds: 0, subjectId: null, kind: "focus" },
  };
}

async function cleanup() {
  for (const root of roots.splice(0)) {
    try { bundle.render(null, root); } catch { /* already gone */ }
    root.remove();
  }
  await sleep(20);
  globalThis.document.body.innerHTML = "";
  bundle.setState({ settingsOpen: false });
}

async function mount(seed = seedData(), stub = {}) {
  resetStub(stub);
  globalThis.localStorage.clear();
  globalThis.localStorage.setItem("neelima.study.v1", JSON.stringify(seed));
  bundle.setState({ settingsOpen: false });
  const root = globalThis.document.createElement("div");
  globalThis.document.body.appendChild(root);
  roots.push(root);
  bundle.render(
    bundle.h(bundle.StudyMode, { onChangeMode() {}, onReturnToCoding() {}, codingActivity: null, mobile: true }),
    root,
  );
  await until("four mobile destinations", () => assert.equal(qa(".study-m-nav-item", root).length, 4));
  await sleep(20);
  return root;
}

function baseSettings() {
  return {
    theme: "light",
    custom_theme: "",
    permission_mode: "ask_writes",
    max_iterations: 25,
    result_cap_bytes: 30720,
    command_timeout_secs: 120,
    shell: null,
    hotkey: "CmdOrCtrl+Alt+Shift+X",
    workspaces: [{ id: "w1", name: "ws", path: "C:/ws" }],
    active_workspace_id: "w1",
    providers: {
      web: [{ id: "web-1", adapter_id: "chatgpt", name: "ChatGPT", url: "https://chatgpt.com/" }],
      ollama: { url: "http://localhost:11434", model: "llama3", num_ctx: 8192, temperature: 0.7, timeout_secs: 600 },
      lmstudio: { url: "http://localhost:1234", model: null, timeout_secs: 600 },
    },
    context: { enabled: false, confirmed: true, web_budget_tokens: 6000, local_budget_tokens: 2500, max_files: 12 },
    command_allow: [],
    command_deny: [],
    update_check_opt_in: false,
  };
}

test("Home is the default mobile destination and the four primary destinations navigate", async (t) => {
  t.after(cleanup);
  const root = await mount();
  assert.equal(q(".study-m-home", root) !== null, true, "mobile Home is first");
  const nav = q(".study-m-nav", root);
  assert.deepEqual(qa("button", nav).map((el) => el.textContent.trim()), ["Home", "Chats", "Library", "Practice"]);
  assert.equal(byAria(nav, "Study settings"), undefined, "Settings is not a primary destination");
  assert.ok(byAria(root, "Study settings"), "Settings stays in the app bar");
  assert.equal(q(".study-workspace", root), null, "the desktop three-column workspace is not rendered");

  click(byText(nav, "Chats"));
  await until("chats destination", () => assert.ok(q(".study-m-chats", root)));
  assert.equal(byAria(nav, "Study settings"), undefined);
  click(byText(q(".study-m-nav", root), "Library"));
  await until("library destination", () => assert.ok(q(".study-m-library", root)));
  click(byText(q(".study-m-nav", root), "Practice"));
  await until("practice destination", () => assert.ok(q(".study-m-practice", root)));
  click(byText(q(".study-m-nav", root), "Home"));
  await until("home destination again", () => assert.ok(q(".study-m-home", root)));
});

test("Chats creates a conversation, reopens it, sends only on submit and preserves draft and scroll", async (t) => {
  t.after(cleanup);
  const root = await mount();
  click(byText(q(".study-m-nav", root), "Chats"));
  await until("chat history", () => assert.ok(q(".study-m-chats", root)));
  assert.ok(q(".study-m-chats", root).textContent.includes("Heart basics"));

  click(q(".study-m-chat-card-open", root));
  await until("conversation screen", () => assert.ok(q(".study-m-chat", root)));
  assert.ok(q(".study-m-chat-log", root).textContent.includes("The heart pumps blood."));
  assert.equal(globalThis.__studyStub.askCalls.length, 0, "opening a chat sends nothing");

  const draft = "What is a valve?";
  await typeInto(q(".study-m-composer textarea", root), draft);
  const log = q(".study-m-chat-log", root);
  log.scrollTop = 42;
  log.dispatchEvent(new globalThis.window.Event("scroll", { bubbles: true }));

  click(byAria(root, "Back to chats"));
  await until("back to history", () => assert.ok(q(".study-m-chats", root)));
  click(byText(q(".study-m-nav", root), "Home"));
  await until("home", () => assert.ok(q(".study-m-home", root)));
  click(byText(q(".study-m-nav", root), "Chats"));
  await until("history again", () => assert.ok(q(".study-m-chats", root)));
  click(q(".study-m-chat-card-open", root));
  await until("conversation again", () => assert.ok(q(".study-m-chat", root)));
  await until("scroll restored", () => assert.equal(q(".study-m-chat-log", root).scrollTop, 42));
  assert.equal(q(".study-m-composer textarea", root).value, draft, "unsent draft is preserved");
  assert.equal(globalThis.__studyStub.askCalls.length, 0, "no request was sent while navigating");

  // New chat + first question creates a conversation and awaits the answer.
  click(byAria(root, "New chat"));
  await until("new chat", () => assert.equal(q(".study-m-chat-head-main h1", root).textContent.trim(), "New chat"));
  await until("provider ready", () => assert.equal(q(".study-m-model .study-model-button", root).getAttribute("data-value"), "ollama"));
  await typeInto(q(".study-m-composer textarea", root), "What are the chambers?");
  submit(q(".study-m-composer", root));
  await until("answer saved", () => assert.ok(q(".study-m-chat-log", root).textContent.includes("Mock answer")));
  assert.equal(globalThis.__studyStub.askCalls.length, 1);
  assert.equal(globalThis.__studyStub.askCalls[0].question, "What are the chambers?");
  const chats = stored().conversations;
  assert.equal(chats.length, 2);
  const created = chats.find((chat) => chat.title.startsWith("What are the chambers?"));
  assert.ok(created, "the first question titles the new conversation");
  assert.equal(created.messages[0].role, "user");
  assert.equal(created.messages[1].text, "Mock answer");

  // Reopen the saved conversation from history.
  click(byAria(root, "Back to chats"));
  await until("history", () => assert.ok(q(".study-m-chats", root)));
  const createdRow = qa(".study-m-chat-card-open", root).find((el) => el.textContent.includes("What are the chambers?"));
  assert.ok(createdRow);
  click(createdRow);
  await until("reopened created chat", () => assert.ok(q(".study-m-chat-log", root).textContent.includes("Mock answer")));
});

test("Stop is a real mode-gated action during generation and leaves the question without a fake answer", async (t) => {
  t.after(cleanup);
  const root = await mount(seedData(), { holdAsk: true });
  click(byText(q(".study-m-nav", root), "Chats"));
  await until("history", () => assert.ok(q(".study-m-chats", root)));
  click(q(".study-m-chat-card-open", root));
  await until("conversation", () => assert.ok(q(".study-m-chat", root)));
  await until("provider ready", () => assert.equal(q(".study-m-model .study-model-button", root).getAttribute("data-value"), "ollama"));
  await typeInto(q(".study-m-composer textarea", root), "Hold this answer");
  submit(q(".study-m-composer", root));
  await until("pending and Stop button", () => assert.ok(byAria(root, "Stop generating")));
  assert.ok(q(".study-msg-pending", root), "generation state is visible");
  click(byAria(root, "Stop generating"));
  await until("stopped", () => assert.ok(byAria(root, "Send question")));
  await sleep(40);
  assert.equal(globalThis.__studyStub.stopCalls, 1);
  assert.equal(globalThis.__studyStub.askCalls.length, 1);
  const savedChat = stored().conversations.find((chat) => chat.id === "chat1");
  assert.equal(savedChat.messages.at(-1).role, "user", "no fake or failed assistant message was added");
  assert.equal(savedChat.messages.at(-1).text, "Hold this answer");
  assert.equal(q(".study-m-chat", root).textContent.includes("Waiting for the model"), false);
});

test("Reader opens full-screen, saves notes, shows details and Ask AI opens document context without sending", async (t) => {
  t.after(cleanup);
  const root = await mount();
  const docRow = qa(".study-m-row", root).find((el) => el.textContent.includes("Heart Notes"));
  assert.ok(docRow, "recent document is on Home");
  click(docRow);
  await until("mobile reader", () => assert.ok(q(".study-m-reader", root)));
  assert.equal(q(".study-m-nav", root), null, "reader is a full-screen route");
  assert.ok(byAria(root, "Ask AI about this document"));
  assert.equal(qa(".study-m-reader button").some((el) => /highlight|annotation/i.test(el.textContent + " " + (el.getAttribute("aria-label") || ""))), false, "no fake highlight or annotation controls");

  click(byAria(root, "More document actions"));
  await until("overflow menu", () => assert.ok(q(".study-m-menu", root)));
  click(byText(root, "Notes", ".study-m-menu button"));
  await until("notes panel", () => assert.ok(q(".study-m-panel-screen textarea")));
  const notes = q(".study-m-panel-screen textarea");
  assert.equal(notes.value, "Old note");
  await typeInto(notes, "Review the four chambers before Friday.");
  assert.equal(stored().documents.find((doc) => doc.id === "d1").notes, "Review the four chambers before Friday.");
  click(byText(root, "Done"));
  await until("notes closed", () => assert.equal(q(".study-m-panel-screen"), null));

  click(byAria(root, "More document actions"));
  await until("menu again", () => assert.ok(q(".study-m-menu", root)));
  click(byText(root, "Details", ".study-m-menu button"));
  await until("details panel", () => assert.ok(q(".study-m-details")));
  assert.ok(q(".study-m-details").textContent.includes("Heart Notes"));
  assert.ok(q(".study-m-details").textContent.includes("Anatomy"));
  click(byText(root, "Done"));
  await until("details closed", () => assert.equal(q(".study-m-panel-screen"), null));

  // Later reopen shows the saved notes.
  click(byAria(root, "Ask AI about this document"));
  await until("chat opened for document", () => assert.ok(q(".study-m-chat", root)));
  assert.ok(q(".study-m-chat-context", root).textContent.includes("Heart Notes"));
  assert.ok(q(".study-m-chip", root).textContent.includes("Heart Notes"));
  assert.equal(globalThis.__studyStub.askCalls.length, 0, "Ask AI opens the conversation; it does not send");
  const conversation = stored().conversations.find((chat) => chat.id === "chat1");
  assert.equal(conversation.documentId, "d1");

  // A document without a conversation creates one with its id and no message.
  click(byAria(root, "Back to chats"));
  await until("history", () => assert.ok(q(".study-m-chats", root)));
  click(byText(q(".study-m-nav", root), "Library"));
  await until("library root", () => assert.ok(q(".study-m-library", root)));
  click(byAria(root, "Search study space"));
  await until("search route", () => assert.ok(q(".study-m-substudy", root)));
  await typeInto(q(".study-m-substudy input", root), "Physics");
  await until("search results", () => assert.ok(q(".study-m-substudy").textContent.includes("Physics PDF")));
  const found = qa(".study-doc-open", q(".study-m-substudy", root)).find((el) => el.textContent.includes("Physics PDF"));
  assert.ok(found, "search result for Physics PDF");
  click(found);
  await until("pdf reader", () => assert.ok(q(".study-m-reader", root)));
  assert.ok(q(".study-m-pager", root), "PDF page controls are visible");
  assert.equal(q(".study-m-pager input", root).value, "1");
  click(byAria(root, "Next page"));
  await until("page two", () => assert.equal(q(".study-m-pager input", root).value, "2"));
  click(byAria(root, "Ask AI about this document"));
  await until("new document conversation", () => assert.ok(q(".study-m-chat", root)));
  assert.equal(stored().conversations.length, 2, "a new document conversation is created");
  const physicsChat = stored().conversations.find((chat) => chat.documentId === "d2");
  assert.ok(physicsChat);
  assert.equal(physicsChat.messages.length, 0, "creating the conversation sends nothing");
  assert.equal(globalThis.__studyStub.askCalls.length, 0);
});

test("Library opens subjects, lists materials and saves a new card; Settings opens from the app bar", async (t) => {
  t.after(cleanup);
  const root = await mount();
  click(byText(q(".study-m-nav", root), "Library"));
  await until("library root", () => assert.ok(q(".study-m-library", root)));
  const subjectButton = qa(".study-m-subject-open", root).find((el) => el.textContent.includes("Anatomy"));
  assert.ok(subjectButton);
  click(subjectButton);
  await until("subject page", () => assert.ok(q(".study-m-subject-hero", root)?.textContent.includes("Anatomy")));
  assert.ok(q(".study-m-doc-list", root).textContent.includes("Heart Notes"));

  const front = qa("input", root).find((el) => (el.getAttribute("placeholder") || "").includes("mitral valve"));
  const back = qa("textarea", root).find((el) => (el.getAttribute("placeholder") || "").includes("answer you want to recall"));
  assert.ok(front && back, "add-card fields exist");
  await typeInto(front, "Which vessel carries oxygenated blood?");
  await typeInto(back, "The aorta.");
  click(byText(root, "Add card"));
  await until("card saved", () => assert.equal(stored().cards.length, 3));
  assert.equal(stored().cards.find((card) => card.front.includes("oxygenated"))?.back, "The aorta.");

  click(byAria(root, "Study settings"));
  assert.equal(bundle.getState().settingsOpen, true);
});

test("Practice starts a round and completes it", async (t) => {
  t.after(cleanup);
  const root = await mount();
  click(byText(q(".study-m-nav", root), "Practice"));
  await until("practice hub", () => assert.ok(q(".study-m-practice", root)));
  const anatomyDeck = qa(".study-m-deck", root).find((el) => el.textContent.includes("Anatomy"));
  assert.ok(anatomyDeck);
  click(byText(anatomyDeck, "Practice 1 due"));
  await until("practice round", () => assert.ok(q(".study-practice-overlay", root)));
  assert.ok(q(".study-practice-prompt", root).textContent.includes("What pumps blood?"));
  click(byText(root, "Show answer"));
  await until("answer shown", () => assert.ok(q(".study-practice-answer", root)));
  assert.ok(q(".study-practice-answer", root).textContent.includes("The heart."));
  click(byText(root, "Good"));
  await until("round finished", () => assert.ok(q(".study-practice", root).textContent.includes("Round finished")));
  const card = stored().cards.find((item) => item.id === "c1");
  assert.equal(card.box, 1);
  assert.ok(card.dueAt > Date.now(), "Good moves the card to a later review");
  assert.equal(stored().timer.kind, "review", "the round uses the existing review timer");
  assert.notEqual(stored().timer.startedAt, null);
  click(byText(root, "Back to Anatomy"));
  await until("round closed", () => assert.equal(q(".study-practice-overlay", root), null));
});

test("Focus timer starts, pauses, resumes, resets and saves a completed session", async (t) => {
  t.after(cleanup);
  const seed = seedData();
  // 45 seconds of stopped time is enough to save a session without waiting.
  seed.timer = { startedAt: null, accumulatedSeconds: 45, subjectId: "s1", kind: "focus" };
  const root = await mount(seed);
  click(byText(root, "Open focus timer"));
  await until("focus route", () => assert.ok(q(".study-m-focus", root)));
  assert.equal(q(".study-m-timer-clock", root).textContent.trim(), "00:45");

  click(byText(root, "Reset"));
  await until("reset", () => assert.equal(stored().timer.accumulatedSeconds, 0));
  click(byText(root, "Start"));
  await until("started", () => assert.notEqual(stored().timer.startedAt, null));
  await sleep(1100);
  click(byText(root, "Pause"));
  await until("paused", () => assert.equal(stored().timer.startedAt, null));
  click(byText(root, "Resume"));
  await until("resumed", () => assert.notEqual(stored().timer.startedAt, null));
  click(byText(root, "Pause"));
  await until("paused again", () => assert.equal(stored().timer.startedAt, null));

  // Make the stopped time long enough to save, then confirm completion feedback.
  bundle.setState({});
  const pausedData = stored();
  pausedData.timer.accumulatedSeconds = 60;
  globalThis.localStorage.setItem("neelima.study.v1", JSON.stringify(pausedData));
  // Reload the screen state through a remount so it reads the adjusted record.
  await cleanup();
  const root2 = await mount(pausedData);
  click(byText(root2, "Open focus timer"));
  await until("focus route again", () => assert.ok(q(".study-m-focus", root2)));
  click(byText(root2, "Save session (1 min)"));
  await until("saved feedback", () => assert.ok(q(".study-m-saved", root2)?.textContent.includes("Saved")));
  assert.equal(stored().sessions.length, 2, "the new session was added without losing history");
});

test("Study Settings uses the shared dialog and hides Coding-only categories", async (t) => {
  t.after(cleanup);
  resetStub();
  bundle.setState({ settings: baseSettings(), settingsOpen: true });
  const root = globalThis.document.createElement("div");
  globalThis.document.body.appendChild(root);
  roots.push(root);
  bundle.render(bundle.h(bundle.SettingsModal, { mode: "study" }), root);
  await until("settings dialog", () => assert.ok(q(".settings-modal", root)));
  const labels = qa(".settings-nav button", root).map((el) => el.textContent.trim());
  const has = (name) => labels.some((label) => label.startsWith(name));
  assert.ok(has("Appearance"));
  assert.ok(has("Providers"));
  assert.ok(has("Safety"));
  assert.ok(has("About"));
  assert.equal(has("Context"), false, "Coding workspace context is hidden in Study");
  assert.equal(has("Skills"), false, "Coding skills are hidden in Study");
  assert.equal(has("Developer"), false, "developer diagnostics are hidden in Study");
});

test("A browser chat is offered in Study, opens its window and answers through the web provider", async (t) => {
  t.after(cleanup);
  const providers = {
    api: [],
    web: [{ id: "web-1", adapter_id: "chatgpt", name: "ChatGPT", url: "https://chatgpt.com/" }],
    adapters: [{ id: "chatgpt", name: "ChatGPT" }],
    ollama: { url: "http://localhost:11434", model: "llama3", num_ctx: 8192, temperature: 0.7, timeout_secs: 600 },
    lmstudio: { url: "http://localhost:1234", model: null, timeout_secs: 600 },
  };
  const root = await mount(seedData(), { providers });
  click(byText(q(".study-m-nav", root), "Chats"));
  await until("history", () => assert.ok(q(".study-m-chats", root)));
  click(q(".study-m-chat-card-open", root));
  await until("conversation", () => assert.ok(q(".study-m-chat", root)));
  await until("browser provider selected", () => assert.equal(q(".study-m-model .study-model-button", root).getAttribute("data-value"), "web:web-1"));
  const trigger = q(".study-m-model .study-model-button", root);
  assert.equal(trigger.querySelector(".study-model-value").textContent.trim(), "ChatGPT · Browser chat");
  assert.equal(q(".study-m-model select", root), null, "the native select is replaced by the themed picker");
  click(trigger);
  await until("themed model list", () => assert.ok(q(".study-m-model .study-model-list[role=listbox]", root)));
  const option = qa(".study-m-model .study-model-option", root).find((el) => el.getAttribute("data-value") === "web:web-1");
  assert.ok(option, "the browser chat is a listbox option");
  assert.equal(option.querySelector(".study-model-option-label").textContent.trim(), "ChatGPT");
  assert.equal(option.querySelector(".study-model-option-model").textContent.trim(), "Browser chat");
  click(trigger);

  // The window button opens the Study browser window and asks Rust to show it.
  click(byAria(root, "Open the ChatGPT window"));
  await until("browser window overlay", () => assert.ok(q(".study-web-window", root)));
  await until("provider login requested", () =>
    assert.ok(globalThis.__studyStub.calls.some((call) => call.name === "providersLogin" && call.args[0] === "web-1")));
  click(byText(root, "Back to Study"));
  await until("window closed", () => assert.equal(q(".study-web-window", root), null));
  await until("closing hides the page", () =>
    assert.equal(globalThis.__studyStub.calls.some((call) => call.name === "webviewMode" && call.args[0] === "chat"), true));

  // A question goes to the web provider.
  await typeInto(q(".study-m-composer textarea", root), "Explain the heart");
  submit(q(".study-m-composer", root));
  await until("answer saved", () => assert.ok(q(".study-m-chat-log", root).textContent.includes("Mock answer")));
  assert.equal(globalThis.__studyStub.askCalls[0].providerId, "web:web-1");
});

test("mobile source contract: safe areas, touch targets, single store, explicit document send and mobile Study-only mode", () => {
  const read = (...parts) => readFileSync(join(uiDir, ...parts), "utf8");
  const css = read("src", "study", "mobile", "study-mobile.css");
  assert.match(css, /env\(safe-area-inset-top/);
  assert.match(css, /env\(safe-area-inset-bottom/);
  assert.match(css, /min-height:\s*44px/);
  assert.match(css, /prefers-reduced-motion:\s*reduce/);
  assert.match(css, /\.study-m-nav-item/);
  assert.match(css, /data-platform="android"\]\s*\.settings-modal/);

  const reader = read("src", "study", "mobile", "StudyMobileReader.tsx");
  assert.match(reader, /Ask AI about this document/);
  assert.match(reader, /Notes/);
  assert.match(reader, /Details/);
  assert.doesNotMatch(reader, />\s*(Highlight|Annotate|Annotations)/i, "no fake highlight controls");
  assert.doesNotMatch(reader, /Exam Mode|Hybrid Mode/);

  const chat = read("src", "study", "mobile", "StudyMobileChat.tsx");
  assert.match(chat, /Stop generating/);
  assert.match(chat, /Choose document context/);
  assert.match(chat, /Only the chosen document is sent with your next question, and only when you press Send/);

  const study = read("src", "components", "StudyMode.tsx");
  assert.match(study, /readStudyData|writeStudyData/);
  assert.match(study, /cmd\.studyStop\(\)/);
  assert.match(study, /StudyMobileNav/);
  assert.match(study, /isMobilePlatform\(\)/);

  const modeSelection = read("src", "components", "ModeSelection.tsx");
  assert.match(modeSelection, /isMobilePlatform\(\)/);
  assert.match(modeSelection, /\{mobile \? \(/);

  const lib = read("..", "src-tauri", "src", "lib.rs");
  const ui = read("..", "src-tauri", "src", "ui.rs");
  const permissions = read("..", "src-tauri", "permissions", "app.toml");
  assert.match(lib, /pub mod study_request;/);
  assert.match(lib, /ui::ui_study_stop,/);
  assert.match(lib, /app\.manage\(study_request::StudyRequestSlot::default\(\)\);/);
  assert.match(permissions, /"ui_study_stop",/);
  assert.match(ui, /pub fn ui_study_stop\(/);
  assert.match(ui, /session\.get\(\) != crate::session_mode::SessionMode::Study/);

  // Browser chats (ChatGPT, Claude…) answer Study questions through the shared
  // web provider path; the manual relay is still refused.
  const studyChatSrc = read("src", "study", "studyChat.ts");
  assert.match(studyChatSrc, /Browser chat/);
  assert.match(studyChatSrc, /id: `web:\$\{web\.id\}`/);
  assert.match(study, /StudyWebWindow/);
  assert.match(study, /cmd\.webviewMode\("chat"\)|onOpenWebWindow/);
  const aside = read("src", "study", "StudyAside.tsx");
  assert.match(aside, /Stop generating/, "desktop Ask panel has a Stop action while an answer runs");
  assert.match(study, /<StudyAside[\s\S]*?onStop=\{stopAnswer\}/, "StudyMode wires the desktop Stop to studyStop");
  const webWindow = read("src", "study", "StudyWebWindow.tsx");
  assert.match(webWindow, /cmd\.providersLogin\(profileId\)/);
  assert.match(webWindow, /cmd\.webviewRect\(/);
  assert.match(webWindow, /cmd\.webviewMode\("chat"\)/);
  assert.match(ui, /struct StudyWebClaim/);
  assert.match(ui, /if provider_id == "manual"/);
  assert.doesNotMatch(ui, /provider_id\.starts_with\("web:"\) \|\| provider_id == "manual"/);
});
