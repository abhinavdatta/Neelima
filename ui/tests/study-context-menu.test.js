// Study Mode context menus: pure data operations plus real Preact rendering in
// jsdom for desktop and mobile. Only the Tauri command layer and PDF canvas
// reader are stubbed; menus, dialogs, storage and all action logic are real.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import esbuild from "esbuild";
import { JSDOM } from "jsdom";

const here = dirname(fileURLToPath(import.meta.url));
const uiDir = join(here, "..");
const outdir = join(uiDir, "..", ".tmp", "study-context-menu-test");
const outfile = join(outdir, "bundle.cjs");

const tauriStub = {
  name: "tauri-stub",
  setup(build) {
    build.onLoad({ filter: /[\\/]src[\\/]tauri\.tsx?$/ }, () => ({
      loader: "ts",
      contents: `
const g = globalThis;
g.__studyStub = g.__studyStub ?? { calls: [], providers: { api: [], ollama: { url: "http://localhost:11434", model: "llama3", num_ctx: 8192, temperature: 0.7, timeout_secs: 600 }, lmstudio: { url: "http://localhost:1234", model: null, timeout_secs: 600 } } };
export const cmd = new Proxy({}, {
  get: (_t, prop) => (...args) => {
    const name = String(prop);
    g.__studyStub.calls.push({ name, args });
    if (name === "providersList") return Promise.resolve(g.__studyStub.providers);
    return Promise.resolve(null);
  },
});
export const listen = () => Promise.resolve(() => {});
`,
    }));
    build.onLoad({ filter: /[\\/]study[\\/]PdfReader\.tsx$/ }, () => ({
      loader: "tsx",
      contents: `
import { useEffect } from "preact/hooks";
export function PdfReader({ page, onPages, onPageText }: any) {
  useEffect(() => {
    onPages?.(3);
    const texts = globalThis.__studyStub?.pageTexts ?? {};
    if (onPageText) for (const [number, text] of Object.entries(texts)) onPageText(Number(number), String(text));
  }, []);
  return <div data-testid="pdf-page">page {page}</div>;
}`,
    }));
  },
};

const entry = `
import { options } from "preact";
options.debounceRendering = (fn) => fn();
export { StudyMode } from "./src/components/StudyMode.tsx";
export { getState, setState } from "./src/store.ts";
export { h, render } from "preact";
import * as studyData from "./src/study/studyData.ts";
export { studyData };
export * as studySelection from "./src/study/studySelection.ts";
`;

const dom = new JSDOM("<!doctype html><html><body></body></html>", {
  pretendToBeVisual: true,
  url: "http://localhost/",
});
const previous = {};
for (const name of [
  "document", "window", "localStorage", "CustomEvent", "Event", "KeyboardEvent", "MouseEvent",
  "Node", "Element", "HTMLElement", "HTMLButtonElement", "HTMLInputElement", "HTMLTextAreaElement",
  "getComputedStyle", "requestAnimationFrame", "cancelAnimationFrame", "navigator", "MutationObserver",
]) {
  try {
    previous[name] = globalThis[name];
    globalThis[name] = dom.window[name];
  } catch {
    previous[name] = undefined;
  }
}
globalThis.window = dom.window;
Object.defineProperty(dom.window.navigator, "clipboard", {
  configurable: true,
  value: { writeText: async (text) => { globalThis.__copiedText = text; } },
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
const data = bundle.studyData;

test.after(() => {
  try { dom.window.close(); } catch { /* already closed */ }
});

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const until = async (desc, cond, timeoutMs = 5000) => {
  const started = Date.now();
  let last;
  while (Date.now() - started < timeoutMs) {
    try {
      await cond();
      return;
    } catch (error) {
      last = error;
    }
    await sleep(10);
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
  qa(selector, root).find((el) => (el.textContent || "").replace(/›/g, "").replace(/\s+/g, " ").trim() === label);
const byAria = (root, label, selector = "button") =>
  qa(selector, root).find((el) => el.getAttribute("aria-label") === label);
const typeInto = (element, value) => {
  assert.ok(element, "input exists");
  element.value = value;
  element.dispatchEvent(new globalThis.window.Event("input", { bubbles: true }));
};
const selectValue = (element, value) => {
  assert.ok(element, "select exists");
  element.value = value;
  element.dispatchEvent(new globalThis.window.Event("input", { bubbles: true }));
  element.dispatchEvent(new globalThis.window.Event("change", { bubbles: true }));
};
const keyDown = (element, key, extra = {}) =>
  element.dispatchEvent(new globalThis.window.KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...extra }));
const rightClick = (element, x = 40, y = 40) => {
  const event = new globalThis.window.MouseEvent("contextmenu", {
    bubbles: true,
    cancelable: true,
    view: globalThis.window,
    clientX: x,
    clientY: y,
  });
  element.dispatchEvent(event);
  return event;
};
const openMenu = async (trigger, root = globalThis.document) => {
  click(trigger);
  await until("context menu opens", () => assert.ok(q(".context-menu.study-context-menu", root)));
  return q(".context-menu.study-context-menu", root);
};
const menuLabels = (menu) =>
  qa(".context-menu-list > .context-menu-entry > button[role=menuitem]", menu)
    .map((el) => (el.textContent || "").replace(/›/g, "").replace(/\s+/g, " ").trim());
const stored = () => JSON.parse(globalThis.localStorage.getItem("neelima.study.v1"));
const roots = [];

function seedData() {
  const now = Date.now();
  return {
    version: 1,
    subjects: [
      { id: "s1", name: "Anatomy", color: "#14a866", createdAt: now - 9000 },
      { id: "s2", name: "Physics", color: "#536ba8", createdAt: now - 8000 },
    ],
    documents: [
      { id: "d1", subjectId: "s1", title: "Heart Notes", text: "The heart has four chambers. Blood flows through the valves.", addedAt: now - 7000, kind: "text", pages: 0, notes: "Old note" },
      { id: "d2", subjectId: "s2", title: "Physics PDF", text: "Motion in one dimension.", addedAt: now - 6000, kind: "pdf", pages: 3, notes: "" },
    ],
    cards: [
      { id: "c1", subjectId: "s1", documentId: "d1", kind: "card", front: "What pumps blood?", back: "The heart.", createdAt: now - 5000, box: 2, dueAt: now + 5000, reviews: 3, lastReviewedAt: now - 5000 },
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
  await sleep(15);
  globalThis.document.body.innerHTML = "";
  bundle.setState({ settingsOpen: false });
}

async function mount({ mobile = false, seed = seedData() } = {}) {
  globalThis.__studyStub = { calls: [], providers: { api: [], ollama: { url: "http://localhost:11434", model: "llama3", num_ctx: 8192, temperature: 0.7, timeout_secs: 600 }, lmstudio: { url: "http://localhost:1234", model: null, timeout_secs: 600 } } };
  globalThis.localStorage.clear();
  globalThis.localStorage.setItem("neelima.study.v1", JSON.stringify(seed));
  bundle.setState({ settingsOpen: false });
  const root = globalThis.document.createElement("div");
  globalThis.document.body.appendChild(root);
  roots.push(root);
  bundle.render(
    bundle.h(bundle.StudyMode, { onChangeMode() {}, onReturnToCoding() {}, codingActivity: null, mobile }),
    root,
  );
  if (mobile) await until("mobile destinations", () => assert.equal(qa(".study-m-nav-item", root).length, 4));
  else await until("desktop workspace", () => assert.ok(q(".study-workspace", root)));
  await sleep(15);
  return root;
}

test("Study context-menu data operations validate input and preserve review state", () => {
  const base = seedData();
  const duplicate = data.renameSubject(base, "s1", "Physics");
  assert.equal(duplicate.ok, false);
  assert.match(duplicate.error, /already exists/);
  const renamed = data.renameSubject(base, "s1", "Human Anatomy");
  assert.equal(renamed.ok, true);
  assert.equal(renamed.value.name, "Human Anatomy");
  assert.equal(data.setSubjectColor(base, "s1", "red").ok, false);
  assert.equal(data.setSubjectColor(base, "s1", "#2f8f9d").value.color, "#2f8f9d");

  assert.equal(data.renameDocument(base, "d1", "   ").ok, false);
  assert.equal(data.renameDocument(base, "d1", "Cardio Notes").value.title, "Cardio Notes");
  assert.equal(data.moveDocument(base, "d1", "missing").ok, false);
  assert.equal(data.moveDocument(base, "d1", "s2").value.subjectId, "s2");

  const original = base.cards[0];
  const edit = data.updateCard(base, "c1", { front: "Which organ pumps blood?", back: "The heart muscle.", kind: "question" });
  assert.equal(edit.ok, true);
  assert.equal(edit.value.box, original.box);
  assert.equal(edit.value.dueAt, original.dueAt);
  assert.equal(edit.value.reviews, original.reviews);
  assert.equal(edit.value.lastReviewedAt, original.lastReviewedAt);
  const sameSubject = { ...base, cards: base.cards.map((card) => card.id === "c2" ? { ...card, subjectId: "s1" } : card) };
  assert.equal(data.updateCard(sameSubject, "c1", { front: "Define velocity" }).ok, false);

  const moved = data.moveCard(base, "c1", "s2");
  assert.equal(moved.ok, true);
  assert.equal(moved.value.subjectId, "s2");
  assert.equal(moved.value.documentId, null, "a link to material outside the new subject is cleared");
  assert.equal(moved.value.box, original.box);
  assert.equal(moved.value.dueAt, original.dueAt);
  const conflictBase = { ...base, cards: base.cards.map((card) => card.id === "c2" ? { ...card, front: original.front } : card) };
  assert.equal(data.moveCard(conflictBase, "c1", "s2").ok, false);

  const copy = data.duplicateCard(base, "c1");
  assert.equal(copy.ok, true);
  assert.notEqual(copy.value.id, "c1");
  assert.equal(copy.value.front, "What pumps blood? (copy)");
  assert.equal(copy.value.box, original.box);
  assert.equal(copy.value.dueAt, original.dueAt);
  assert.equal(copy.value.reviews, original.reviews);
  const copyTwice = data.duplicateCard(copy.data, "c1");
  assert.equal(copyTwice.value.front, "What pumps blood? (copy 2)");

  assert.equal(data.moveConversation(base, "chat1", "missing").ok, false);
  const chatMoved = data.moveConversation(base, "chat1", "s2");
  assert.equal(chatMoved.ok, true);
  assert.equal(chatMoved.value.subjectId, "s2");

  const removed = data.removeSubject(base, "s1");
  assert.equal(removed.documents.some((doc) => doc.id === "d1"), false);
  const chat = removed.conversations.find((item) => item.id === "chat1");
  assert.ok(chat, "conversation stays when its subject is deleted");
  assert.equal(chat.subjectId, null);
  assert.equal(chat.documentId, null, "the link to a deleted material is cleared");
  assert.equal(data.removeSession(base, "sess1").sessions.length, 0);
});

test("desktop subject and document menus run real actions, validation and confirmations", async (t) => {
  t.after(cleanup);
  const root = await mount();
  const sidebar = q(".study-sidebar", root);

  const subjectTrigger = byAria(sidebar, "More actions for Anatomy");
  const menu = await openMenu(subjectTrigger, root);
  assert.deepEqual(menuLabels(menu), ["Open", "Rename", "Change color", "View details", "Delete subject…"]);
  assert.equal(q(".study-reader", root) !== null, true, "opening the menu does not open the subject or change route");
  keyDown(q("button[role=menuitem]", menu), "Escape");
  await until("Escape closes the menu", () => assert.equal(q(".context-menu", root), null));
  await until("focus returns to the trigger", () => assert.equal(globalThis.document.activeElement, subjectTrigger));

  // Normal click on a Library subject card keeps its original action.
  click(byText(q(".study-sidebar .study-nav"), "Library"));
  await until("library subject list", () => assert.ok(q(".study-subjects", root)));
  const anatomyCard = qa(".study-subject", root).find((el) => el.textContent.includes("Anatomy"));
  click(byText(anatomyCard, "Open"));
  await until("subject page opens", () => assert.ok(byText(root, "Start focus session")));

  // Rename through the subject menu prompt.
  await openMenu(byAria(sidebar, "More actions for Anatomy"), root);
  click(byText(q(".context-menu", root), "Rename"));
  await until("rename dialog", () => assert.ok(q(".motion-dialog input")));
  typeInto(q(".motion-dialog input"), "Human Anatomy");
  click(byText(q(".motion-dialog"), "Rename"));
  await until("subject renamed", () => assert.equal(stored().subjects.find((s) => s.id === "s1").name, "Human Anatomy"));

  // A failed rename keeps data and shows a warning notice.
  await openMenu(byAria(sidebar, "More actions for Human Anatomy"), root);
  click(byText(q(".context-menu", root), "Rename"));
  await until("rename dialog again", () => assert.ok(q(".motion-dialog input")));
  typeInto(q(".motion-dialog input"), "Physics");
  click(byText(q(".motion-dialog"), "Rename"));
  await until("duplicate warning", () => assert.ok(q(".study-notice-warn", root)?.textContent.includes("already exists")));
  assert.equal(stored().subjects.find((s) => s.id === "s1").name, "Human Anatomy");

  // Color submenu writes the subject colour.
  await openMenu(byAria(sidebar, "More actions for Human Anatomy"), root);
  click(byText(q(".context-menu", root), "Change color"));
  await until("colour submenu", () => assert.ok(q(".context-submenu")));
  click(byText(q(".context-submenu"), "Teal"));
  await until("colour saved", () => assert.equal(stored().subjects.find((s) => s.id === "s1").color, "#2f8f9d"));

  // Rename the document from the Library row.
  const docTrigger = byAria(root, "More actions for Heart Notes");
  await openMenu(docTrigger, root);
  click(byText(q(".context-menu", root), "Rename"));
  await until("document rename dialog", () => assert.ok(q(".motion-dialog input")));
  typeInto(q(".motion-dialog input"), "Cardio Notes");
  click(byText(q(".motion-dialog"), "Rename"));
  await until("document renamed", () => assert.equal(stored().documents.find((d) => d.id === "d1").title, "Cardio Notes"));

  // Move the document into Physics.
  await openMenu(byAria(root, "More actions for Cardio Notes"), root);
  click(byText(q(".context-menu", root), "Move to subject"));
  await until("move submenu", () => assert.ok(q(".context-submenu")));
  click(byText(q(".context-submenu"), "Physics"));
  await until("document moved", () => assert.equal(stored().documents.find((d) => d.id === "d1").subjectId, "s2"));

  // Open Physics, view details, cancel delete, then confirm delete.
  click(q(".study-back", root));
  await until("subject list", () => assert.ok(q(".study-subjects", root)));
  const physicsCard = qa(".study-subject", root).find((el) => el.textContent.includes("Physics"));
  click(byText(physicsCard, "Open"));
  await until("physics subject page", () => assert.ok(q(".study-docs", root)?.textContent.includes("Cardio Notes")));

  await openMenu(byAria(root, "More actions for Cardio Notes"), root);
  click(byText(q(".context-menu", root), "View details"));
  await until("details dialog", () => assert.ok(q(".motion-dialog .study-details")));
  assert.ok(q(".motion-dialog .study-details", root).textContent.includes("Cardio Notes"));
  click(byText(q(".motion-dialog"), "Close"));
  await until("details closed", () => assert.equal(q(".motion-dialog"), null));

  await openMenu(byAria(root, "More actions for Cardio Notes"), root);
  click(byText(q(".context-menu", root), "Remove material…"));
  await until("confirmation dialog", () => assert.ok(q(".modal .confirm-body")));
  assert.match(q(".modal .confirm-body", root).textContent, /permanently removes/i);
  assert.match(q(".modal .confirm-body", root).textContent, /linked card stays/i);
  click(byText(q(".modal"), "Cancel"));
  await until("cancel closes dialog", () => assert.equal(q(".modal"), null));
  assert.ok(stored().documents.some((d) => d.id === "d1"), "cancel keeps the material");

  await openMenu(byAria(root, "More actions for Cardio Notes"), root);
  click(byText(q(".context-menu", root), "Remove material…"));
  await until("confirmation dialog again", () => assert.ok(q(".modal")));
  click(byText(q(".modal"), "Remove material"));
  await until("material removed", () => assert.equal(stored().documents.some((d) => d.id === "d1"), false));
  assert.equal(stored().cards.find((c) => c.id === "c1").documentId, null, "linked card stays without the link");
  assert.equal(stored().conversations.find((c) => c.id === "chat1").documentId, null, "linked conversation stays without the link");

  // Delete the subject from its sidebar menu; conversations stay.
  await openMenu(byAria(sidebar, "More actions for Physics"), root);
  click(byText(q(".context-menu", root), "Delete subject…"));
  await until("delete subject confirmation", () => assert.ok(q(".modal")));
  assert.match(q(".modal .confirm-body", root).textContent, /permanently removes the subject/i);
  click(byText(q(".modal"), "Delete subject"));
  await until("subject deleted", () => assert.equal(stored().subjects.some((s) => s.id === "s2"), false));
  assert.ok(stored().conversations.some((c) => c.id === "chat1"), "conversation is preserved");
});

test("Study left navigation hides and reopens and has its own left-click menu", async (t) => {
  t.after(cleanup);
  const root = await mount();
  const sidebar = q(".study-sidebar", root);
  assert.ok(sidebar, "left navigation starts open");

  const navTrigger = byAria(sidebar, "More actions for Study navigation");
  assert.ok(navTrigger, "dedicated left-click menu trigger exists");
  const menu = await openMenu(navTrigger, root);
  assert.deepEqual(menuLabels(menu), [
    "New chat",
    "Home",
    "Library",
    "Search",
    "Collapse all subjects",
    "Expand all subjects",
    "Hide navigation",
    "Settings",
  ]);
  click(byText(menu, "Hide navigation"));
  await until("sidebar hidden from its menu", () => assert.equal(q(".study-sidebar", root), null));
  assert.ok(q(".study-workspace.nav-closed", root), "workspace records the hidden navigation state");

  const show = byAria(root, "Show navigation");
  assert.ok(show, "left-side button reopens the navigation");
  assert.equal(q(".mode-header-actions .study-nav-toggle", root), null, "the mode header no longer holds the navigation toggle");
  click(show);
  await until("sidebar reopened", () => assert.ok(q(".study-sidebar", root)));
  assert.equal(q(".study-workspace.nav-closed", root), null);

  const secondMenu = await openMenu(byAria(q(".study-sidebar", root), "More actions for Study navigation"), root);
  click(byText(secondMenu, "Hide navigation"));
  await until("sidebar hidden from its menu again", () => assert.equal(q(".study-sidebar", root), null));
  click(byAria(root, "Show navigation"));
  await until("sidebar reopened from left side", () => assert.ok(q(".study-sidebar", root)));
});

test("desktop card, conversation and session menus use real operations", async (t) => {
  t.after(cleanup);
  const root = await mount();
  const sidebar = q(".study-sidebar", root);
  click(byText(q(".study-sidebar .study-nav"), "Library"));
  await until("library subject list", () => assert.ok(q(".study-subjects", root)));
  const anatomyCard = qa(".study-subject", root).find((el) => el.textContent.includes("Anatomy"));
  click(byText(anatomyCard, "Open"));
  await until("subject page", () => assert.ok(q(".study-cards", root)));

  // Duplicate twice quickly: the second click in the same menu must not run again.
  const cardTrigger = byAria(root, "More actions for What pumps blood?");
  const menu = await openMenu(cardTrigger, root);
  assert.ok(menuLabels(menu).includes("Edit"));
  assert.ok(menuLabels(menu).includes("Duplicate"));
  const duplicateButton = byText(menu, "Duplicate");
  click(duplicateButton);
  click(duplicateButton);
  await until("one copy created", () => assert.equal(stored().cards.length, 3));
  const copy = stored().cards.find((card) => card.front === "What pumps blood? (copy)");
  assert.ok(copy, "copy has a unique prompt suffix");
  assert.equal(copy.box, 2);
  assert.equal(copy.reviews, 3);
  const originalDue = stored().cards.find((card) => card.id === "c1").dueAt;

  // Edit keeps the review schedule.
  await openMenu(byAria(root, "More actions for What pumps blood?"), root);
  click(byText(q(".context-menu", root), "Edit"));
  await until("edit card dialog", () => assert.ok(q(".motion-dialog input")));
  typeInto(q(".motion-dialog input"), "Which organ pumps blood?");
  typeInto(q(".motion-dialog textarea"), "The heart muscle.");
  click(byText(q(".motion-dialog"), "Save changes"));
  await until("card edited", () => assert.equal(stored().cards.find((c) => c.id === "c1").front, "Which organ pumps blood?"));
  const edited = stored().cards.find((c) => c.id === "c1");
  assert.equal(edited.box, 2);
  assert.equal(edited.dueAt, originalDue);

  // Move the card to Physics.
  await openMenu(byAria(root, "More actions for Which organ pumps blood?"), root);
  click(byText(q(".context-menu", root), "Move to subject"));
  await until("card move submenu", () => assert.ok(q(".context-submenu")));
  click(byText(q(".context-submenu"), "Physics"));
  await until("card moved", () => assert.equal(stored().cards.find((c) => c.id === "c1").subjectId, "s2"));
  assert.equal(stored().cards.find((c) => c.id === "c1").documentId, null);

  // Delete the copy with cancel and confirm.
  await openMenu(byAria(root, "More actions for What pumps blood? (copy)"), root);
  click(byText(q(".context-menu", root), "Delete card…"));
  await until("delete card confirmation", () => assert.ok(q(".modal")));
  click(byText(q(".modal"), "Cancel"));
  await until("card delete cancelled", () => assert.equal(q(".modal"), null));
  assert.equal(stored().cards.length, 3);
  await openMenu(byAria(root, "More actions for What pumps blood? (copy)"), root);
  click(byText(q(".context-menu", root), "Delete card…"));
  await until("delete card confirmation again", () => assert.ok(q(".modal")));
  click(byText(q(".modal"), "Delete card"));
  await until("copy deleted", () => assert.equal(stored().cards.length, 2));

  // Conversation menu in the sidebar: rename, detach subject, details, delete.
  click(byText(q(".study-sidebar .study-segment"), "Chats"));
  await until("chats list", () => assert.ok(byAria(sidebar, "More actions for Heart basics")));
  await openMenu(byAria(sidebar, "More actions for Heart basics"), root);
  click(byText(q(".context-menu", root), "Rename"));
  await until("conversation rename dialog", () => assert.ok(q(".motion-dialog input")));
  typeInto(q(".motion-dialog input"), "Heart study");
  click(byText(q(".motion-dialog"), "Rename"));
  await until("conversation renamed", () => assert.equal(stored().conversations[0].title, "Heart study"));

  await openMenu(byAria(sidebar, "More actions for Heart study"), root);
  click(byText(q(".context-menu", root), "Move to subject"));
  await until("conversation move submenu", () => assert.ok(q(".context-submenu")));
  click(byText(q(".context-submenu"), "No subject"));
  await until("conversation detached", () => assert.equal(stored().conversations[0].subjectId, null));

  await openMenu(byAria(sidebar, "More actions for Heart study"), root);
  click(byText(q(".context-menu", root), "View details"));
  await until("conversation details", () => assert.ok(q(".motion-dialog .study-details")));
  assert.ok(q(".motion-dialog .study-details", root).textContent.includes("Conversation"));
  click(byText(q(".motion-dialog"), "Close"));
  await until("details closed", () => assert.equal(q(".motion-dialog"), null));

  await openMenu(byAria(sidebar, "More actions for Heart study"), root);
  click(byText(q(".context-menu", root), "Delete conversation…"));
  await until("delete conversation confirmation", () => assert.ok(q(".modal")));
  click(byText(q(".modal"), "Delete conversation"));
  await until("conversation deleted", () => assert.equal(stored().conversations.length, 0));

  // Session menu on Home: details and delete.
  click(byText(q(".study-sidebar .study-nav"), "Home"));
  await until("home sessions", () => assert.ok(q(".study-sessions", root)));
  await openMenu(byAria(root, "More actions for Study session"), root);
  click(byText(q(".context-menu", root), "View details"));
  await until("session details", () => assert.ok(q(".motion-dialog .study-details")));
  assert.ok(q(".motion-dialog .study-details", root).textContent.includes("Focus session"));
  click(byText(q(".motion-dialog"), "Close"));
  await until("session details closed", () => assert.equal(q(".motion-dialog"), null));

  await openMenu(byAria(root, "More actions for Study session"), root);
  click(byText(q(".context-menu", root), "Delete session…"));
  await until("delete session confirmation", () => assert.ok(q(".modal")));
  click(byText(q(".modal"), "Delete session"));
  await until("session deleted", () => assert.equal(stored().sessions.length, 0));
});

test("desktop right-click, keyboard, edge placement and reader tab menus work without changing tabs", async (t) => {
  t.after(cleanup);
  const root = await mount();
  const sidebar = q(".study-sidebar", root);

  // Right-click a sidebar document row near the bottom-right screen edge.
  const docButton = qa(".study-tree-doc", sidebar).find((el) => el.textContent.includes("Heart Notes"));
  const event = rightClick(docButton, globalThis.window.innerWidth - 4, globalThis.window.innerHeight - 4);
  assert.equal(event.defaultPrevented, true, "the Study item owns its right-click");
  await until("right-click menu", () => assert.ok(q(".context-menu.study-context-menu", root)));
  const menu = q(".context-menu.study-context-menu", root);
  assert.ok(menuLabels(menu).includes("Copy reference"));
  const left = parseFloat(menu.style.left);
  const top = parseFloat(menu.style.top);
  assert.ok(left <= globalThis.window.innerWidth - 8);
  assert.ok(top <= globalThis.window.innerHeight - 8);
  keyDown(q("button[role=menuitem]", menu), "Escape");
  await until("right-click menu closed", () => assert.equal(q(".context-menu", root), null));

  // Keyboard ContextMenu key opens, Arrow keys move focus, Escape restores focus.
  const subjectTrigger = byAria(sidebar, "More actions for Anatomy");
  subjectTrigger.focus();
  keyDown(subjectTrigger, "ContextMenu");
  await until("keyboard menu", () => assert.ok(q(".context-menu", root)));
  await until("first item focused", () => assert.equal(globalThis.document.activeElement?.textContent.trim(), "Open"));
  keyDown(globalThis.document.activeElement, "ArrowDown");
  await until("second item focused", () => assert.equal(globalThis.document.activeElement?.textContent.trim(), "Rename"));
  keyDown(globalThis.document.activeElement, "Escape");
  await until("keyboard menu closed", () => assert.equal(q(".context-menu", root), null));
  await until("keyboard focus restored", () => assert.equal(globalThis.document.activeElement, subjectTrigger));

  // Outside pointer closes.
  await openMenu(subjectTrigger, root);
  globalThis.document.body.dispatchEvent(new globalThis.window.Event("pointerdown", { bubbles: true }));
  await until("outside pointer closes", () => assert.equal(q(".context-menu", root), null));

  // Open a second document so there are two reader tabs.
  const physicsDoc = qa(".study-tree-doc", sidebar).find((el) => el.textContent.includes("Physics PDF"));
  click(physicsDoc);
  await until("second tab active", () => assert.equal(qa(".study-doc-tab", root).length, 2));

  // The tab trigger opens its menu without switching tabs.
  const heartTabTrigger = byAria(root, "More actions for Heart Notes tab");
  const tabMenu = await openMenu(heartTabTrigger, root);
  assert.ok(menuLabels(tabMenu).includes("Close tab"));
  assert.ok(menuLabels(tabMenu).includes("Close other tabs"));
  assert.equal(qa(".study-doc-tab.active", root).some((el) => el.textContent.includes("Physics PDF")), true);

  click(byText(tabMenu, "Close tab"));
  await until("first tab closed", () => assert.equal(qa(".study-doc-tab", root).length, 1));
  assert.equal(qa(".study-doc-tab.active", root)[0].textContent.includes("Physics PDF"), true, "the active tab is unchanged");

  // Tab right-click opens the same menu.
  const activeTab = q(".study-doc-tab.active", root);
  const tabEvent = rightClick(activeTab);
  assert.equal(tabEvent.defaultPrevented, true);
  await until("tab right-click menu", () => assert.ok(q(".context-menu", root)));
  keyDown(globalThis.document.activeElement, "Escape");
  await until("tab menu closed", () => assert.equal(q(".context-menu", root), null));

  // Removing the item while its menu is open closes the orphaned menu.
  const row = subjectTrigger.closest(".study-tree-row");
  await openMenu(subjectTrigger, root);
  row.remove();
  await until("menu closes when its item is removed", () => assert.equal(q(".context-menu", root), null));
});

test("mobile uses a bottom-sheet menu with persistent triggers and real actions", async (t) => {
  t.after(cleanup);
  Object.defineProperty(dom.window, "innerWidth", { configurable: true, writable: true, value: 390 });
  Object.defineProperty(dom.window, "innerHeight", { configurable: true, writable: true, value: 844 });
  const root = await mount({ mobile: true });

  const subjectTrigger = byAria(root, "More actions for Anatomy");
  assert.ok(subjectTrigger, "subject has a persistent menu trigger without hover");
  click(subjectTrigger);
  await until("bottom sheet", () => assert.ok(q(".context-menu.is-sheet", root)));
  assert.ok(q(".context-menu-scrim", root));
  assert.ok(q(".context-menu-sheet-head", root).textContent.includes("Anatomy"));
  assert.deepEqual(menuLabels(q(".context-menu.is-sheet", root)), ["Open", "Rename", "Change color", "View details", "Delete subject…"]);
  keyDown(globalThis.document.activeElement, "Escape");
  await until("sheet closed", () => assert.equal(q(".context-menu.is-sheet", root), null));

  // Normal subject click still opens the subject.
  click(q(".study-m-subject", root));
  await until("mobile subject page", () => assert.ok(q(".study-m-subject-hero", root)?.textContent.includes("Anatomy")));

  // Document menu from the mobile Library list.
  const docTrigger = byAria(root, "More actions for Heart Notes");
  assert.ok(docTrigger, "document row has a persistent trigger");
  const docMenu = await openMenu(docTrigger, root);
  assert.ok(docMenu.classList.contains("is-sheet"));
  click(byText(docMenu, "View details"));
  await until("mobile details dialog", () => assert.ok(q(".motion-dialog .study-details")));
  click(byText(q(".motion-dialog"), "Close"));
  await until("mobile details closed", () => assert.equal(q(".motion-dialog"), null));

  await openMenu(byAria(root, "More actions for Heart Notes"), root);
  click(byText(q(".context-menu", root), "Remove material…"));
  await until("mobile delete confirmation", () => assert.ok(q(".modal")));
  click(byText(q(".modal"), "Remove material"));
  await until("mobile material removed", () => assert.equal(stored().documents.some((d) => d.id === "d1"), false));

  // Mobile Chats menu: rename and delete.
  click(byText(q(".study-m-nav", root), "Chats"));
  await until("mobile chats", () => assert.ok(q(".study-m-chats", root)));
  await openMenu(byAria(root, "More actions for Heart basics"), root);
  click(byText(q(".context-menu", root), "Rename"));
  await until("mobile rename dialog", () => assert.ok(q(".motion-dialog input")));
  typeInto(q(".motion-dialog input"), "Heart chat");
  click(byText(q(".motion-dialog"), "Rename"));
  await until("mobile chat renamed", () => assert.equal(stored().conversations[0].title, "Heart chat"));

  await openMenu(byAria(root, "More actions for Heart chat"), root);
  click(byText(q(".context-menu", root), "Delete conversation…"));
  await until("mobile chat delete confirmation", () => assert.ok(q(".modal")));
  click(byText(q(".modal"), "Delete conversation"));
  await until("mobile chat deleted", () => assert.equal(stored().conversations.length, 0));

  // Mobile Practice deck menu uses the same deck actions.
  click(byText(q(".study-m-nav", root), "Practice"));
  await until("mobile practice", () => assert.ok(q(".study-m-practice", root)));
  const deckMenu = await openMenu(byAria(root, "More actions for Anatomy deck"), root);
  assert.deepEqual(menuLabels(deckMenu), ["Practice due cards", "Practice all cards", "Open subject", "View details"]);
  assert.equal(q("button[role=menuitem]", deckMenu).disabled, true, "no due cards gives a disabled due action");
  click(byText(deckMenu, "Open subject"));
  await until("deck opens subject", () => assert.ok(q(".study-m-subject-hero", root)?.textContent.includes("Anatomy")));
});

test("selection context sends only the chosen page and supports context modes", async (t) => {
  t.after(cleanup);
  const seed = seedData();
  seed.documents[1].text = "ALPHA BRAVO CHARLIE";
  const root = await mount({ seed });
  globalThis.__studyStub.pageTexts = { 1: "ALPHA", 2: "BRAVO", 3: "CHARLIE" };
  const sidebar = q(".study-sidebar", root);
  click(qa(".study-tree-doc", sidebar).find((el) => el.textContent.includes("Physics PDF")));
  await until("pdf reader", () => assert.ok(q(".study-reader [data-testid=pdf-page]", root)));
  await until("provider ready", () => assert.ok(q(".study-model-button", root)?.textContent.includes("Ollama")));

  // Move to page 2 and select it for AI context.
  click(byAria(root, "Next page"));
  await until("page 2", () => assert.equal(q(".study-pager input", root).value, "2"));
  click(byAria(root, "Select current page for AI context"));
  await until("selection card", () => assert.ok(q(".study-context-card", root)));
  assert.match(q(".study-context-label", root).textContent, /Selected page · 2/);
  assert.match(q(".study-context-preview", root).textContent, /Selected page · 2/);

  // Send: the outgoing payload must contain BRAVO only.
  typeInto(q(".study-composer textarea", root), "What is on this page?");
  click(byAria(root, "Send question"));
  await until("studyAsk call", () => assert.ok(globalThis.__studyStub.calls.some((call) => call.name === "studyAsk")));
  const first = globalThis.__studyStub.calls.filter((call) => call.name === "studyAsk")[0].args[0];
  assert.match(first.document.text, /BRAVO/);
  assert.equal(first.document.text.includes("ALPHA"), false, "unselected page 1 is absent");
  assert.equal(first.document.text.includes("CHARLIE"), false, "unselected page 3 is absent");
  assert.match(first.document.text, /\[Source: PDF, pages 2\]/);

  // Switch to entire-document context explicitly.
  await until("send ready again", () => assert.ok(byAria(root, "Send question")));
  selectValue(q(".study-context-mode select", root), "document");
  await until("document mode", () => assert.equal(q(".study-context-mode select", root).value, "document"));
  typeInto(q(".study-composer textarea", root), "Summarize everything.");
  click(byAria(root, "Send question"));
  await until("second studyAsk call", () => assert.equal(globalThis.__studyStub.calls.filter((call) => call.name === "studyAsk").length, 2));
  const second = globalThis.__studyStub.calls.filter((call) => call.name === "studyAsk")[1].args[0];
  assert.match(second.document.text, /ALPHA BRAVO CHARLIE/);
  assert.match(second.document.text, /\[Source: PDF\]/);

  // Remove the selected context before sending.
  click(byAria(root, "Remove selected context"));
  await until("selection removed", () => assert.equal(q(".study-context-card", root), null));
  assert.ok(q(".study-composer-chip", root), "the document chip returns");

  // Document viewer right-click menu offers page selection.
  const viewer = q(".study-page-scroll", root);
  const event = rightClick(viewer, 80, 80);
  assert.equal(event.defaultPrevented, true);
  await until("viewer menu", () => assert.ok(q(".context-menu.study-context-menu", root)));
  const labels = menuLabels(q(".context-menu.study-context-menu", root));
  assert.ok(labels.includes("Ask AI about this document"));
  assert.ok(labels.includes("Select this page for AI context"));
  click(byText(q(".context-menu.study-context-menu", root), "Select this page for AI context"));
  await until("page selected from menu", () => assert.ok(q(".study-context-card", root)));

  // Assistant response right-click menu copies the real response.
  const assistant = q(".study-msg-assistant", root);
  rightClick(assistant, 60, 60);
  await until("message menu", () => assert.ok(q(".context-menu.study-context-menu", root)));
  const messageLabels = menuLabels(q(".context-menu.study-context-menu", root));
  assert.ok(messageLabels.includes("Copy response"));
  assert.ok(messageLabels.includes("Copy as Markdown"));
  click(byText(q(".context-menu.study-context-menu", root), "Copy response"));
  await until("response copied", () => assert.ok(globalThis.__copiedText));
});

test("context-menu AI actions send the chosen selection to studyAsk immediately", async (t) => {
  t.after(cleanup);
  const root = await mount();
  globalThis.__studyStub.pageTexts = { 1: "ALPHA", 2: "BRAVO CHARLIE", 3: "DELTA" };
  const sidebar = q(".study-sidebar", root);
  click(qa(".study-tree-doc", sidebar).find((el) => el.textContent.includes("Physics PDF")));
  await until("pdf reader", () => assert.ok(q(".study-reader [data-testid=pdf-page]", root)));
  await until("provider ready", () => assert.ok(q(".study-model-button", root)?.textContent.includes("Ollama")));
  click(byAria(root, "Next page"));
  await until("page 2", () => assert.equal(q(".study-pager input", root).value, "2"));

  const navToggle = q(".study-reader-bar .study-nav-toggle", root);
  assert.ok(navToggle, "the navigation toggle sits in the reader bar");
  assert.equal(navToggle.getAttribute("aria-label"), "Hide navigation");
  assert.equal(q(".study-reader-bar .study-zoom-group", root)?.previousElementSibling, navToggle, "the toggle is beside the zoom group");

  const page = q(".study-reader [data-testid=pdf-page]", root);
  const range = globalThis.document.createRange();
  range.selectNodeContents(page);
  const selection = globalThis.window.getSelection();
  selection.removeAllRanges();
  selection.addRange(range);
  page.dispatchEvent(new globalThis.window.MouseEvent("mouseup", { bubbles: true }));
  await until("selected text context", () => assert.match(q(".study-context-label", root)?.textContent ?? "", /Selected text · Page 2/));

  rightClick(q(".study-page-scroll", root), 80, 80);
  await until("selection viewer menu", () => assert.ok(q(".context-menu.study-context-menu", root)));
  const selectionMenu = q(".context-menu.study-context-menu", root);
  assert.ok(menuLabels(selectionMenu).includes("Ask AI about selection"));
  click(byText(selectionMenu, "Ask AI about selection"));
  await until("studyAsk from selection menu", () => assert.ok(globalThis.__studyStub.calls.some((call) => call.name === "studyAsk")));
  const first = globalThis.__studyStub.calls.filter((call) => call.name === "studyAsk")[0].args[0];
  assert.match(first.question, /Explain this selection/);
  assert.match(first.document.text, /page 2/);
  assert.equal(first.document.text.includes("ALPHA"), false, "the rest of the document is not sent");
  await until("assistant answer saved", () => {
    const chat = stored().conversations.find((item) => item.id === "chat1");
    assert.ok(chat.messages.some((message) => message.role === "user" && message.text === "Explain this selection."));
    assert.ok(chat.messages.some((message) => message.role === "assistant" && /empty answer/.test(message.text)));
  });

  // Remove the selection, then ask about the current page from the viewer menu.
  click(byAria(root, "Remove selected context"));
  await until("selection cleared", () => assert.equal(q(".study-context-card", root), null));
  selection.removeAllRanges();
  rightClick(q(".study-page-scroll", root), 80, 80);
  await until("page viewer menu", () => assert.ok(q(".context-menu.study-context-menu", root)));
  const pageMenu = q(".context-menu.study-context-menu", root);
  assert.ok(menuLabels(pageMenu).includes("Ask AI about this page"));
  click(byText(pageMenu, "Ask AI about this page"));
  await until("second studyAsk", () => assert.equal(globalThis.__studyStub.calls.filter((call) => call.name === "studyAsk").length, 2));
  const second = globalThis.__studyStub.calls.filter((call) => call.name === "studyAsk")[1].args[0];
  assert.match(second.question, /Explain this page/);
  assert.match(second.document.text, /BRAVO CHARLIE/);
  assert.equal(second.document.text.includes("ALPHA"), false, "unselected page 1 is absent");
  assert.equal(second.document.text.includes("DELTA"), false, "unselected page 3 is absent");
  await until("page context shown", () => assert.match(q(".study-context-label", root)?.textContent ?? "", /Selected page · 2/));
});

test("selection builders keep only chosen text, pages, slides and ranges", () => {
  const sel = bundle.studySelection;
  const base = seedData();
  const pdf = { ...base.documents[1], text: "ALPHA BRAVO CHARLIE", pages: 3 };
  const pageSelection = sel.selectionFromPages(pdf, [2]);
  assert.equal(pageSelection.label, "Selected page · 2");
  const pagePayload = sel.buildStudyContext(pdf, pageSelection, { 1: "ALPHA", 2: "BRAVO", 3: "CHARLIE" });
  assert.match(pagePayload.text, /BRAVO/);
  assert.equal(pagePayload.text.includes("ALPHA"), false);
  assert.equal(pagePayload.text.includes("CHARLIE"), false);
  assert.match(pagePayload.text, /\[Source: PDF, pages 2\]/);

  const multi = sel.selectionFromPages(pdf, [2, 5, 8]);
  assert.equal(multi.label, "Selected pages · 2, 5, 8");
  assert.equal(sel.formatPageList([3, 4, 5, 6, 7]), "3–7");
  assert.equal(sel.formatPageList([2, 5, 8]), "2, 5, 8");

  const surrounding = sel.buildStudyContext(pdf, { ...pageSelection, contextMode: "surrounding" }, { 1: "ALPHA", 2: "BRAVO", 3: "CHARLIE" });
  assert.match(surrounding.text, /ALPHA/);
  assert.match(surrounding.text, /BRAVO/);
  assert.match(surrounding.text, /CHARLIE/);

  const textDoc = { ...base.documents[0], text: "First paragraph.\n\nSecond paragraph has KEY IDEA.\n\nThird paragraph." };
  const textSelection = sel.selectionFromText(textDoc, "KEY IDEA");
  const textPayload = sel.buildStudyContext(textDoc, textSelection);
  assert.equal(textPayload.text.includes("First paragraph"), false);
  assert.match(textPayload.text, /KEY IDEA/);
  const textSurrounding = sel.buildStudyContext(textDoc, { ...textSelection, contextMode: "surrounding" });
  assert.match(textSurrounding.text, /Second paragraph/);
  assert.match(textSurrounding.text, /Third paragraph/);

  const deck = { ...base.documents[1], format: "pptx", kind: "text", text: "[Slide 1]\nALPHA\n\n[Slide 2]\nBRAVO\n\n[Slide 3]\nCHARLIE" };
  const slideSelection = sel.selectionFromPages(deck, [2]);
  assert.equal(slideSelection.label, "Selected slide · 2");
  const slidePayload = sel.buildStudyContext(deck, slideSelection);
  assert.match(slidePayload.text, /BRAVO/);
  assert.equal(slidePayload.text.includes("ALPHA"), false);
  assert.match(slidePayload.text, /\[Source: PowerPoint presentation, slides 2\]/);

  const book = { ...base.documents[1], format: "xlsx", kind: "text", text: "[Sheet: Data]\nA1: 10\nB1: 20\n\n[Sheet: Other]\nA1: 99" };
  const rangeSelection = sel.selectionFromSheet(book, "Data", "A1:B1", "A1: 10\nB1: 20");
  assert.equal(rangeSelection.label, "Selected range · Data!A1:B1");
  const rangePayload = sel.buildStudyContext(book, rangeSelection);
  assert.match(rangePayload.text, /A1: 10/);
  assert.equal(rangePayload.text.includes("99"), false);
  assert.match(rangePayload.text, /\[Source: Excel workbook, Data, cells A1:B1\]/);
});
