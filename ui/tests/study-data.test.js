// Study Mode domain rules. Pure functions only: limits, timer arithmetic,
// session saving, cascade delete and the week window are the parts a person
// can get wrong silently, so they are pinned here.
import test from "node:test";
import assert from "node:assert/strict";
import esbuild from "esbuild";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const uiDir = join(here, "..");
const built = esbuild.buildSync({
  entryPoints: [join(uiDir, "src", "study", "studyData.ts")],
  absWorkingDir: uiDir,
  bundle: true,
  format: "cjs",
  platform: "node",
  write: false,
  tsconfig: join(uiDir, "tsconfig.json"),
  logLevel: "silent",
});
const mod = { exports: {} };
new Function("module", "exports", built.outputFiles[0].text)(mod, mod.exports);
const study = mod.exports;

const T0 = 1_760_000_000_000;

function withSubject(name = "Anatomy") {
  const created = study.addSubject(study.emptyStudyData(), name, T0);
  assert.equal(created.ok, true);
  return created;
}

test("an empty study space has no subjects, materials or sessions and a stopped timer", () => {
  const data = study.emptyStudyData();
  assert.deepEqual(data.subjects, []);
  assert.deepEqual(data.documents, []);
  assert.deepEqual(data.sessions, []);
  assert.equal(data.timer.startedAt, null);
  assert.equal(data.timer.accumulatedSeconds, 0);
  assert.equal(data.version, 1);
});

test("unreadable storage degrades to an empty space instead of throwing", () => {
  for (const raw of [null, undefined, 42, "nope", [], { subjects: "no" }]) {
    const data = study.normalizeStudyData(raw, T0);
    assert.equal(data.subjects.length, 0);
    assert.equal(data.documents.length, 0);
    assert.equal(data.sessions.length, 0);
  }
});

test("a material whose subject is gone is dropped, and bad colours are repaired", () => {
  const data = study.normalizeStudyData({
    version: 1,
    subjects: [
      { id: "s1", name: "Physics", color: "not-a-colour", createdAt: T0 },
      { id: "s1", name: "Duplicate id", createdAt: T0 },
      { id: "s2", name: "   " },
    ],
    documents: [
      { id: "d1", subjectId: "s1", title: "Chapter 1", text: "Motion in one dimension." },
      { id: "d2", subjectId: "missing", title: "Orphan", text: "Nobody owns this." },
    ],
  }, T0);
  assert.equal(data.subjects.length, 2, "the duplicate id is re-keyed, the blank name is dropped");
  assert.match(data.subjects[0].color, /^#[0-9a-f]{6}$/);
  assert.equal(data.documents.length, 1);
  assert.equal(data.documents[0].title, "Chapter 1");
});

test("a timer still marked running from a closed app comes back paused", () => {
  const stale = study.normalizeStudyData(
    { timer: { startedAt: T0 - 9 * 60 * 60 * 1000, accumulatedSeconds: 120, kind: "focus" } },
    T0,
  );
  assert.equal(stale.timer.startedAt, null);
  assert.equal(stale.timer.accumulatedSeconds, 120);

  const live = study.normalizeStudyData({ timer: { startedAt: T0 - 60_000, accumulatedSeconds: 0 } }, T0);
  assert.equal(live.timer.startedAt, T0 - 60_000);
});

test("subjects reject blank and duplicate names but accept a trimmed name", () => {
  const created = withSubject("  Anatomy  ");
  assert.equal(created.value.name, "Anatomy");
  assert.equal(study.addSubject(created.data, "   ", T0).ok, false);
  assert.equal(study.addSubject(created.data, "anatomy", T0).ok, false);
  assert.equal(created.data.subjects.length, 1);
});

test("materials need a real subject and real text; the title falls back", () => {
  const created = withSubject();
  const data = created.data;
  assert.equal(study.addDocument(data, { subjectId: "nope", title: "x", text: "text" }, T0).ok, false);
  assert.equal(study.addDocument(data, { subjectId: created.value.id, title: "x", text: "   " }, T0).ok, false);
  const added = study.addDocument(data, { subjectId: created.value.id, title: "  ", text: "Cell structure." }, T0);
  assert.equal(added.ok, true);
  assert.equal(added.value.title, "Untitled material");
  assert.equal(added.data.documents.length, 1);
});

test("a session under 30 seconds is refused and a real one is newest first", () => {
  const data = withSubject().data;
  const short = study.addSession(data, { subjectId: null, kind: "focus", startedAt: T0 - 10_000, endedAt: T0, seconds: 10 });
  assert.equal(short.ok, false);
  assert.equal(short.data.sessions.length, 0);

  const first = study.addSession(data, { subjectId: null, kind: "focus", startedAt: T0 - 600_000, endedAt: T0, seconds: 600, notes: "  " });
  const second = study.addSession(first.data, { subjectId: null, kind: "review", startedAt: T0 - 60_000, endedAt: T0, seconds: 60 });
  assert.equal(second.data.sessions.length, 2);
  assert.equal(second.data.sessions[0].seconds, 60);
  assert.equal(second.data.sessions[0].kind, "review");
});

test("the timer derives elapsed time, pauses, resumes and saves exactly once", () => {
  const created = withSubject();
  const started = study.startTimer(created.data, created.value.id, "focus", T0);
  assert.equal(study.elapsedSeconds(started.timer, T0 + 90_000), 90);

  const paused = study.pauseTimer(started, T0 + 120_000);
  assert.equal(paused.timer.startedAt, null);
  assert.equal(study.elapsedSeconds(paused.timer, T0 + 500_000), 120, "a paused timer does not count");

  const resumed = study.resumeTimer(paused, T0 + 600_000);
  assert.equal(study.elapsedSeconds(resumed.timer, T0 + 660_000), 180);

  const finished = study.finishTimer(resumed, "  Finished chapter 2  ", T0 + 660_000);
  assert.equal(finished.ok, true);
  assert.equal(finished.value.seconds, 180);
  assert.equal(finished.value.notes, "Finished chapter 2");
  assert.equal(finished.value.subjectId, created.value.id);
  assert.equal(finished.data.sessions.length, 1);
  assert.equal(finished.data.timer.startedAt, null);
  assert.equal(finished.data.timer.accumulatedSeconds, 0);

  const again = study.finishTimer(finished.data, "", T0 + 700_000);
  assert.equal(again.ok, false, "a stopped timer cannot save a second session");
  assert.equal(again.data.sessions.length, 1);
});

test("a countdown length counts down, expires once and survives pause, reset and normalize", () => {
  const created = withSubject();
  const empty = study.emptyStudyData();
  assert.equal(empty.timer.targetSeconds, 0, "the timer starts as a count-up stopwatch");

  const target = study.setTimerTarget(created.data, 25 * 60);
  const started = study.startTimer(target, created.value.id, "focus", T0);
  assert.equal(started.timer.targetSeconds, 1500);
  assert.equal(study.timerRemaining(started.timer, T0), 1500);
  assert.equal(study.timerRemaining(started.timer, T0 + 60_000), 1440);
  assert.equal(study.timerRemaining(started.timer, T0 + 1500_000), 0);

  const paused = study.pauseTimer(started, T0 + 120_000);
  assert.equal(study.resumeTimer(paused, T0 + 600_000).timer.targetSeconds, 1500);
  const expired = study.expireTimer(started);
  assert.equal(expired.timer.startedAt, null);
  assert.equal(expired.timer.accumulatedSeconds, 1500, "expiry pauses at the countdown target");
  assert.equal(study.resetTimer(expired).timer.targetSeconds, 1500, "discard keeps the chosen length");
  assert.equal(study.setTimerTarget(created.data, -5).timer.targetSeconds, 0, "negative lengths clamp to 0");

  const restored = study.normalizeStudyData(
    { timer: { startedAt: null, accumulatedSeconds: 0, targetSeconds: 900 } },
    T0,
  );
  assert.equal(restored.timer.targetSeconds, 900);
  const old = study.normalizeStudyData({ timer: { accumulatedSeconds: 30 } }, T0);
  assert.equal(old.timer.targetSeconds, 0, "older records load as count-up timers");
});

test("removing a subject also removes its material and sessions and clears the timer", () => {
  const created = withSubject();
  const other = study.addSubject(created.data, "Chemistry", T0);
  const withDoc = study.addDocument(other.data, { subjectId: created.value.id, title: "Notes", text: "Bones." }, T0).data;
  const withSession = study.addSession(withDoc, {
    subjectId: created.value.id, kind: "focus", startedAt: T0 - 600_000, endedAt: T0, seconds: 600,
  }).data;
  const withTimer = study.startTimer(withSession, created.value.id, "focus", T0);

  const removed = study.removeSubject(withTimer, created.value.id);
  assert.equal(removed.subjects.length, 1);
  assert.equal(removed.subjects[0].name, "Chemistry");
  assert.equal(removed.documents.length, 0);
  assert.equal(removed.sessions.length, 0);
  assert.equal(removed.timer.subjectId, null);
});

test("statistics total all time and split the last seven days", () => {
  const created = withSubject();
  let data = study.addSession(created.data, {
    subjectId: created.value.id, kind: "focus", startedAt: T0 - 30 * 86_400_000, endedAt: T0 - 30 * 86_400_000, seconds: 600,
  }).data;
  data = study.addSession(data, {
    subjectId: created.value.id, kind: "focus", startedAt: T0 - 86_400_000, endedAt: T0 - 86_400_000, seconds: 1_800,
  }).data;

  const stats = study.studyStats(data, T0);
  assert.equal(stats.subjectCount, 1);
  assert.equal(stats.sessionCount, 2);
  assert.equal(stats.totalSeconds, 2_400);
  assert.equal(stats.weekSeconds, 1_800);
  assert.equal(stats.weekSessions, 1);
  assert.equal(stats.subjectTotals[created.value.id], 2_400);
});

test("duration and clock formatting stay readable", () => {
  assert.equal(study.formatStudyDuration(0), "0 s");
  assert.equal(study.formatStudyDuration(45), "45 s");
  assert.equal(study.formatStudyDuration(600), "10 min");
  assert.equal(study.formatStudyDuration(3_600), "1 h");
  assert.equal(study.formatStudyDuration(3_900), "1 h 5 min");
  assert.equal(study.formatClock(0), "00:00");
  assert.equal(study.formatClock(65), "01:05");
  assert.equal(study.formatClock(3_725), "1:02:05");
});

test("a file name becomes a material title without its path or extension", () => {
  assert.equal(study.documentTitleFromFile("C:\\notes\\Chapter 4.pdf"), "Chapter 4");
  assert.equal(study.documentTitleFromFile("/tmp/lecture-notes.md"), "lecture-notes");
  assert.equal(study.documentTitleFromFile(".pdf"), "Untitled material");
});

test("a material above the documented text limit is refused, never cut", () => {
  const created = withSubject();
  const exact = "a".repeat(study.MAX_DOCUMENT_TEXT);
  const accepted = study.addDocument(created.data, { subjectId: created.value.id, title: "Exact", text: exact }, T0);
  assert.equal(accepted.ok, true);
  assert.equal(accepted.value.text.length, study.MAX_DOCUMENT_TEXT);

  const refused = study.addDocument(
    created.data,
    { subjectId: created.value.id, title: "Too long", text: `${exact}a` },
    T0,
  );
  assert.equal(refused.ok, false);
  assert.match(refused.error, /24,000 characters or fewer/);
  assert.equal(refused.data.documents.length, 0, "nothing is stored for a refused material");
});

test("material saved under the old 60,000-character limit is read back whole", () => {
  const legacyText = "b".repeat(30_000);
  const data = study.normalizeStudyData({
    subjects: [{ id: "s1", name: "Physics", createdAt: T0 }],
    documents: [{ id: "d1", subjectId: "s1", title: "Long chapter", text: legacyText, addedAt: T0 }],
  }, T0);
  assert.equal(data.documents.length, 1);
  assert.equal(data.documents[0].text.length, 30_000, "a lower new limit must not cut stored material");
});

test("a new card needs a subject, a prompt and an answer, and starts due", () => {
  const created = withSubject();
  const data = created.data;
  assert.equal(study.addCard(data, { subjectId: "nope", front: "Q", back: "A" }, T0).ok, false);
  assert.equal(study.addCard(data, { subjectId: created.value.id, front: "  ", back: "A" }, T0).ok, false);
  assert.equal(study.addCard(data, { subjectId: created.value.id, front: "Q", back: "  " }, T0).ok, false);

  const added = study.addCard(
    data,
    { subjectId: created.value.id, kind: "question", front: "  What is a synapse?  ", back: " A gap between neurons. " },
    T0,
  );
  assert.equal(added.ok, true);
  assert.equal(added.value.front, "What is a synapse?");
  assert.equal(added.value.kind, "question");
  assert.equal(added.value.box, 0);
  assert.equal(added.value.dueAt, T0);
  assert.equal(added.data.cards.length, 1);

  const duplicate = study.addCard(added.data, { subjectId: created.value.id, front: "what is a synapse?", back: "Other" }, T0);
  assert.equal(duplicate.ok, false);

  const other = study.addSubject(added.data, "Chemistry", T0);
  assert.equal(
    study.addCard(other.data, { subjectId: other.value.id, front: "What is a synapse?", back: "Allowed elsewhere" }, T0).ok,
    true,
  );
});

test("grading moves a card between boxes and sets its next due time", () => {
  const created = withSubject();
  const added = study.addCard(created.data, { subjectId: created.value.id, front: "Q", back: "A" }, T0);
  const card = added.value;

  const good = study.gradeCard(added.data, card.id, "good", T0);
  assert.equal(good.cards[0].box, 1);
  assert.equal(good.cards[0].dueAt, T0 + 86_400_000);
  assert.equal(good.cards[0].reviews, 1);

  const easy = study.gradeCard(good, card.id, "easy", T0);
  assert.equal(easy.cards[0].box, 3);
  assert.equal(easy.cards[0].dueAt, T0 + 7 * 86_400_000);

  const again = study.gradeCard(easy, card.id, "again", T0);
  assert.equal(again.cards[0].box, 0);
  assert.equal(again.cards[0].dueAt, T0, "again is due at once");
  assert.equal(again.cards[0].reviews, 3);

  let top = again;
  for (let step = 0; step < 10; step += 1) top = study.gradeCard(top, card.id, "easy", T0);
  assert.equal(top.cards[0].box, study.MAX_CARD_BOX, "a box never grows past the top");
});

test("the practice queue takes due cards of one subject, lowest box first", () => {
  const created = withSubject();
  const other = study.addSubject(created.data, "Chemistry", T0);
  const one = study.addCard(other.data, { subjectId: created.value.id, front: "A", back: "1" }, T0);
  const two = study.addCard(one.data, { subjectId: created.value.id, front: "B", back: "2" }, T0);
  const three = study.addCard(two.data, { subjectId: other.value.id, front: "C", back: "3" }, T0);
  const first = one.value;
  const second = two.value;
  assert.ok(first && second && three.value);

  assert.deepEqual(
    study.practiceQueue(three.data, { subjectId: created.value.id }, T0).map((card) => card.id),
    [first.id, second.id],
  );

  const later = study.gradeCard(three.data, second.id, "easy", T0);
  assert.deepEqual(
    study.practiceQueue(later, { subjectId: created.value.id }, T0 + 1000).map((card) => card.id),
    [first.id],
    "a card in a later box is not due yet",
  );
  assert.deepEqual(
    study.practiceQueue(later, { subjectId: created.value.id, includeFuture: true }, T0 + 1000).map((card) => card.id),
    [first.id, second.id],
    "an extra round takes every card, ordered by box",
  );
  assert.equal(study.practiceQueue(later, { subjectId: created.value.id, includeFuture: true, limit: 1 }, T0 + 1000).length, 1);
});

test("card counts split due and total per subject", () => {
  const created = withSubject();
  const other = study.addSubject(created.data, "Chemistry", T0);
  const one = study.addCard(other.data, { subjectId: created.value.id, front: "A", back: "1" }, T0);
  const graded = study.gradeCard(one.data, one.value.id, "good", T0);
  const both = study.addCard(graded, { subjectId: other.value.id, front: "B", back: "2" }, T0).data;

  const stats = study.cardStats(both, T0);
  assert.equal(stats.total, 2);
  assert.equal(stats.due, 1);
  assert.deepEqual(stats.perSubject[created.value.id], { total: 1, due: 0 });
  assert.deepEqual(stats.perSubject[other.value.id], { total: 1, due: 1 });
});

test("removing a subject removes its cards and removing a material only unlinks them", () => {
  const created = withSubject();
  const withDocument = study.addDocument(created.data, { subjectId: created.value.id, title: "Notes", text: "Bones." }, T0).data;
  const document = withDocument.documents[0];
  const withCard = study.addCard(
    withDocument,
    { subjectId: created.value.id, documentId: document.id, front: "Q", back: "A" },
    T0,
  ).data;
  assert.equal(withCard.cards[0].documentId, document.id);

  const unlinked = study.removeDocument(withCard, document.id);
  assert.equal(unlinked.cards.length, 1);
  assert.equal(unlinked.cards[0].documentId, null);

  const removed = study.removeSubject(withCard, created.value.id);
  assert.equal(removed.cards.length, 0);
});

test("stored cards are repaired: orphans dropped, bad links cleared, box clamped", () => {
  const data = study.normalizeStudyData({
    subjects: [{ id: "s1", name: "Physics", createdAt: T0 }],
    documents: [],
    cards: [
      { id: "c1", subjectId: "s1", documentId: "gone", front: "Q1", back: "A1", box: 99, dueAt: T0 },
      { id: "c1", subjectId: "s1", front: "Q2", back: "A2" },
      { id: "c3", subjectId: "missing", front: "Q3", back: "A3" },
      { id: "c4", subjectId: "s1", front: "Q4", back: "   " },
    ],
  }, T0);
  assert.equal(data.cards.length, 2, "the orphan, the blank answer and the duplicate id are handled");
  assert.equal(data.cards[0].documentId, null);
  assert.equal(data.cards[0].box, study.MAX_CARD_BOX);
  assert.equal(data.cards[0].kind, "card");
  assert.notEqual(data.cards[0].id, data.cards[1].id);
});

test("documents carry kind, pages and notes; old records read as text with no notes", () => {
  const created = withSubject();
  const added = study.addDocument(
    created.data,
    { subjectId: created.value.id, title: "Paper", text: "Body.", kind: "pdf", pages: 15 },
    T0,
  );
  assert.equal(added.value.kind, "pdf");
  assert.equal(added.value.pages, 15);
  assert.equal(added.value.notes, "");

  const old = study.normalizeStudyData({
    subjects: [{ id: "s1", name: "Physics" }],
    documents: [{ id: "d1", subjectId: "s1", title: "Old", text: "Text." }],
  }, T0);
  assert.equal(old.documents[0].kind, "text");
  assert.equal(old.documents[0].pages, 0);
  assert.equal(old.documents[0].notes, "");

  const noted = study.setDocumentNotes(added.data, added.value.id, "  keep the indent\n");
  assert.equal(noted.documents[0].notes, "  keep the indent\n");
  assert.equal(study.setDocumentPages(noted, added.value.id, 20).documents[0].pages, 20);
});

test("a conversation takes its title from the first question and keeps message whitespace", () => {
  const data = withSubject().data;
  const created = study.createConversation(data, { subjectId: data.subjects[0].id }, T0);
  assert.equal(created.ok, true);
  assert.equal(created.value.title, "New chat");

  const asked = study.appendConversationMessage(created.data, created.value.id, { role: "user", text: "  Explain Figure 1\nplease  " }, T0 + 1000);
  assert.equal(asked.ok, true);
  const chat = asked.data.conversations[0];
  assert.equal(chat.title, "Explain Figure 1 please");
  assert.equal(chat.messages[0].text, "  Explain Figure 1\nplease  ");
  assert.equal(chat.updatedAt, T0 + 1000);

  const answered = study.appendConversationMessage(asked.data, chat.id, { role: "assistant", text: "    indented code\n", failed: false }, T0 + 2000);
  assert.equal(answered.data.conversations[0].messages[1].role, "assistant");
  assert.equal(answered.data.conversations[0].messages[1].text, "    indented code\n");

  const failed = study.appendConversationMessage(answered.data, chat.id, { role: "assistant", text: "network down", failed: true }, T0 + 3000);
  assert.equal(failed.data.conversations[0].messages[2].failed, true);

  assert.equal(study.appendConversationMessage(failed.data, chat.id, { role: "user", text: "   " }, T0).ok, false);
  assert.equal(study.appendConversationMessage(failed.data, "missing", { role: "user", text: "Hi" }, T0).ok, false);
  assert.equal(study.deleteConversation(failed.data, chat.id).conversations.length, 0);
});

test("stored conversations are repaired and survive a missing subject or document", () => {
  const data = study.normalizeStudyData({
    subjects: [{ id: "s1", name: "Physics" }],
    documents: [{ id: "d1", subjectId: "s1", title: "Notes", text: "Text." }],
    conversations: [
      {
        id: "c1",
        title: "  Chat  ",
        subjectId: "s1",
        documentId: "gone",
        messages: [{ role: "user", text: "Hi" }, { role: "assistant", text: "" }, { role: "assistant", text: "Hello", failed: true }],
      },
      { id: "c1", title: "Duplicate id", messages: [] },
      { id: "c3", subjectId: "missing", documentId: "missing", title: "" },
    ],
  }, T0);
  assert.equal(data.conversations.length, 3);
  assert.equal(data.conversations.find((chat) => chat.title === "Chat").messages.length, 2);
  assert.equal(data.conversations.find((chat) => chat.title === "Chat").documentId, null);
  assert.equal(data.conversations.find((chat) => chat.title === "Duplicate id").id === "c1", false);
  assert.equal(data.conversations.find((chat) => chat.title === "New chat").subjectId, null);
});
