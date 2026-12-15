import { useState } from "preact/hooks";
import {
  MAX_CARD_BACK,
  MAX_CARD_FRONT,
  MAX_DOCUMENT_TEXT,
  addCard,
  addDocument,
  addSubject,
  cardStats,
  documentTitleFromFile,
  formatStudyDuration,
  removeCard,
  removeDocument,
  removeSubject,
  startTimer,
  studyStats,
} from "./studyData";
import type { StudyData, StudyDocument, StudyKind } from "./studyData";
import { deleteStudyFile, saveStudyFile } from "./studyFiles";
import { extractAttachment, validateAttachment } from "../attachments";

const formatDate = (timestamp: number) => new Date(timestamp).toLocaleDateString();

/** Library: subjects, materials (import, paste, open, delete), cards and the
 *  practice entry. It reuses the existing Study rules and limits unchanged. */
export function StudyLibrary({
  data,
  subjectId,
  onChange,
  onNotice,
  onSelectSubject,
  onOpenDocument,
  onPractice,
}: {
  data: StudyData;
  subjectId: string | null;
  onChange: (next: StudyData | ((data: StudyData) => StudyData)) => StudyData;
  onNotice: (text: string, tone?: "ok" | "warn") => void;
  onSelectSubject: (subjectId: string | null) => void;
  onOpenDocument: (documentId: string) => void;
  onPractice: (subjectId: string, mode: "due" | "all") => void;
}) {
  const [newSubject, setNewSubject] = useState("");
  const [importing, setImporting] = useState(false);
  const [pasteTitle, setPasteTitle] = useState("");
  const [pasteText, setPasteText] = useState("");
  const [newFront, setNewFront] = useState("");
  const [newBack, setNewBack] = useState("");
  const [newCardKind, setNewCardKind] = useState<"card" | "question">("card");
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);

  const now = Date.now();
  const stats = studyStats(data, now);
  const cards = cardStats(data, now);
  const activeSubject = subjectId ? data.subjects.find((subject) => subject.id === subjectId) ?? null : null;

  const commit = (change: { ok: boolean; data: StudyData; error?: string }): boolean => {
    onChange(change.data);
    if (!change.ok) onNotice(change.error ?? "That change could not be saved.", "warn");
    return change.ok;
  };

  const createSubject = (event: Event) => {
    event.preventDefault();
    const created = addSubject(data, newSubject, Date.now());
    if (!commit(created)) return;
    setNewSubject("");
    const subject = created.value;
    if (subject) onSelectSubject(subject.id);
    onNotice(`Added “${subject?.name ?? "subject"}”.`);
  };

  const importFile = async (file: File | null) => {
    if (!file || !activeSubject) return;
    const check = validateAttachment(file, 0);
    if (check.error) {
      onNotice(check.error, "warn");
      return;
    }
    setImporting(true);
    try {
      const extracted = await extractAttachment(file);
      const text = extracted.text.trim();
      if (!text) {
        onNotice("No readable text in this file. A scanned PDF needs a text copy.", "warn");
        return;
      }
      const title = documentTitleFromFile(file.name);
      if (extracted.truncated || text.length > MAX_DOCUMENT_TEXT) {
        onNotice(
          `“${title}” is longer than ${MAX_DOCUMENT_TEXT.toLocaleString()} characters, so it was not imported. Split the file or paste the part you need.`,
          "warn",
        );
        return;
      }
      const extension = file.name.split(".").pop()?.toLowerCase() ?? "";
      const isPdf = extension === "pdf" || file.type === "application/pdf";
      const added = addDocument(data, { subjectId: activeSubject.id, title, text, kind: isPdf ? "pdf" : "text" }, Date.now());
      if (!commit(added)) return;
      const document = added.value;
      if (document && isPdf) {
        try {
          await saveStudyFile(document.id, await file.arrayBuffer(), file.name);
        } catch {
          onNotice(`“${title}” was added, but its PDF pages could not be stored. The text is still usable.`, "warn");
        }
      }
      onNotice(`Added “${title}”.`);
      if (document) onOpenDocument(document.id);
    } catch (error) {
      onNotice(`Could not read that file: ${String(error)}`, "warn");
    } finally {
      setImporting(false);
    }
  };

  const addPasted = () => {
    if (!activeSubject) return;
    const title = pasteTitle.trim() || "Pasted material";
    const added = addDocument(data, { subjectId: activeSubject.id, title, text: pasteText }, Date.now());
    if (!commit(added)) return;
    setPasteTitle("");
    setPasteText("");
    onNotice(`Added “${title}”.`);
  };

  const createCard = () => {
    if (!activeSubject) return;
    const added = addCard(
      data,
      { subjectId: activeSubject.id, kind: newCardKind, front: newFront, back: newBack },
      Date.now(),
    );
    if (!commit(added)) return;
    setNewFront("");
    setNewBack("");
    onNotice("Card added. It is ready to practice.");
  };

  const removeDoc = (document: StudyDocument) => {
    onChange(removeDocument(data, document.id));
    if (document.kind === "pdf") void deleteStudyFile(document.id);
    onNotice(`Removed “${document.title}”.`);
  };

  if (!activeSubject) {
    return (
      <div class="study-scroll">
        <div class="study-shell">
          <p class="mode-eyebrow">LIBRARY</p>
          <h1 id="study-mode-title">Library</h1>
          <p class="study-lede">
            Group material by subject. Open a file to read it in the reader, or ask about it in the conversation.
          </p>

          <section class="study-section" aria-labelledby="study-subjects-title">
            <div class="study-section-head">
              <h2 id="study-subjects-title">Subjects</h2>
              <span class="dim">{stats.subjectCount} of 40</span>
            </div>
            <form class="study-inline-form" onSubmit={createSubject}>
              <input
                aria-label="New subject name"
                placeholder="Add a subject, for example Human Anatomy"
                maxLength={80}
                value={newSubject}
                onInput={(event: any) => setNewSubject(event.currentTarget.value)}
              />
              <button class="study-primary" type="submit">Add subject</button>
            </form>
            {data.subjects.length === 0 ? (
              <p class="study-empty">No subjects yet. Add one, then import your notes or a textbook chapter.</p>
            ) : (
              <div class="study-subjects">
                {data.subjects.map((subject) => {
                  const documents = data.documents.filter((document) => document.subjectId === subject.id).length;
                  const subjectCardCount = cards.perSubject[subject.id]?.total ?? 0;
                  const subjectDueCount = cards.perSubject[subject.id]?.due ?? 0;
                  const studied = stats.subjectTotals[subject.id] ?? 0;
                  const confirming = confirmDelete === subject.id;
                  return (
                    <article class="study-subject" key={subject.id} style={`--study-subject:${subject.color}`}>
                      <div class="study-subject-head">
                        <span class="study-subject-dot" aria-hidden="true" />
                        <h3>{subject.name}</h3>
                      </div>
                      <p class="study-subject-meta">
                        {documents === 1 ? "1 material" : `${documents} materials`} ·{" "}
                        {subjectCardCount === 1 ? "1 card" : `${subjectCardCount} cards`}
                        {subjectDueCount > 0 ? ` (${subjectDueCount} due)` : ""} ·{" "}
                        {formatStudyDuration(studied)} studied
                      </p>
                      <div class="study-subject-actions">
                        <button class="study-primary" type="button" onClick={() => { setConfirmDelete(null); onSelectSubject(subject.id); }}>
                          Open
                        </button>
                        <button
                          class="ghost study-danger"
                          type="button"
                          onClick={() => {
                            if (!confirming) {
                              setConfirmDelete(subject.id);
                              return;
                            }
                            setConfirmDelete(null);
                            for (const document of data.documents.filter((item) => item.subjectId === subject.id)) {
                              if (document.kind === "pdf") void deleteStudyFile(document.id);
                            }
                            onChange(removeSubject(data, subject.id));
                            onNotice(`Removed “${subject.name}” and its material.`);
                          }}
                        >
                          {confirming ? "Confirm delete" : "Delete"}
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      </div>
    );
  }

  const subjectDocuments = data.documents.filter((document) => document.subjectId === activeSubject.id);
  const subjectCards = data.cards.filter((card) => card.subjectId === activeSubject.id);
  const subjectCardTotals = cards.perSubject[activeSubject.id] ?? { total: 0, due: 0 };
  const subjectSessions = data.sessions.filter((session) => session.subjectId === activeSubject.id);
  const startFocus = () => {
    onChange(startTimer(data, activeSubject.id, "focus" as StudyKind, Date.now()));
    onNotice("Focus timer started for this subject.");
  };

  return (
    <div class="study-scroll">
      <div class="study-shell">
        <button class="study-back" type="button" onClick={() => onSelectSubject(null)}>← All subjects</button>
        <p class="mode-eyebrow">SUBJECT</p>
        <h1 id="study-mode-title">{activeSubject.name}</h1>
        <p class="study-lede">
          {subjectDocuments.length === 1 ? "1 material" : `${subjectDocuments.length} materials`} ·{" "}
          {formatStudyDuration(stats.subjectTotals[activeSubject.id] ?? 0)} studied
        </p>
        <div class="study-subject-bar">
          <button class="study-primary" type="button" onClick={startFocus}>Start focus session</button>
          <button class="ghost" type="button" onClick={() => onPractice(activeSubject.id, "due")}>
            {subjectCardTotals.due > 0 ? `Practice ${subjectCardTotals.due} due` : "Practice all cards"}
          </button>
        </div>

        <section class="study-card" aria-labelledby="study-add-title">
          <div class="study-card-head">
            <div>
              <h2 id="study-add-title">Add material</h2>
              <p>
                PDF, DOCX, TXT, Markdown, CSV or JSON up to 15 MB, with up to{" "}
                {MAX_DOCUMENT_TEXT.toLocaleString()} characters of text. The text stays in this app.
              </p>
            </div>
          </div>
          <div class="study-import-row">
            <input
              type="file"
              aria-label="Import study material"
              accept=".pdf,.docx,.txt,.md,.markdown,.csv,.json"
              onChange={(event: any) => void importFile(event.currentTarget.files?.[0] ?? null)}
            />
            {importing ? <span class="dim" role="status">Reading the file…</span> : null}
          </div>
          <details class="study-paste">
            <summary>Paste text instead</summary>
            <div class="study-paste-fields">
              <input
                aria-label="Material title"
                placeholder="Title (optional)"
                maxLength={120}
                value={pasteTitle}
                onInput={(event: any) => setPasteTitle(event.currentTarget.value)}
              />
              <textarea
                aria-label="Material text"
                rows={6}
                maxLength={MAX_DOCUMENT_TEXT}
                placeholder="Paste your notes or reading here."
                value={pasteText}
                onInput={(event: any) => setPasteText(event.currentTarget.value)}
              />
              <span class="dim">
                {pasteText.length.toLocaleString()} of {MAX_DOCUMENT_TEXT.toLocaleString()} characters
              </span>
              <button class="study-primary" type="button" disabled={!pasteText.trim()} onClick={addPasted}>
                Add pasted material
              </button>
            </div>
          </details>
        </section>

        <section class="study-section" aria-labelledby="study-materials-title">
          <div class="study-section-head">
            <h2 id="study-materials-title">Materials</h2>
            <span class="dim">{subjectDocuments.length}</span>
          </div>
          {subjectDocuments.length === 0 ? (
            <p class="study-empty">No material yet. Import a file or paste text above.</p>
          ) : (
            <ul class="study-docs">
              {subjectDocuments.map((document) => (
                <li class="study-doc" key={document.id}>
                  <button class="study-doc-open" type="button" onClick={() => onOpenDocument(document.id)}>
                    <b>{document.title}</b>
                    <span class="dim">
                      {document.kind === "pdf" ? `PDF${document.pages > 0 ? ` · ${document.pages} pages` : ""} · ` : ""}
                      {document.text.length.toLocaleString()} characters · added {formatDate(document.addedAt)}
                    </span>
                  </button>
                  <button class="ghost study-danger" type="button" onClick={() => removeDoc(document)}>
                    Delete
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section class="study-section" aria-labelledby="study-cards-title">
          <div class="study-section-head">
            <h2 id="study-cards-title">Cards and questions</h2>
            <span class="dim">
              {subjectCardTotals.total === 1 ? "1 card" : `${subjectCardTotals.total} cards`} · {subjectCardTotals.due} due
            </span>
          </div>
          {subjectCards.length === 0 ? (
            <p class="study-empty">
              No cards yet. Add a prompt and its answer below, then practice them. A question card first asks you to type an answer.
            </p>
          ) : (
            <>
              <div class="study-card-actions">
                <button class="study-primary" type="button" onClick={() => onPractice(activeSubject.id, "due")}>
                  {subjectCardTotals.due > 0 ? `Practice ${subjectCardTotals.due} due` : "Practice all cards"}
                </button>
                {subjectCardTotals.due > 0 ? (
                  <button class="ghost" type="button" onClick={() => onPractice(activeSubject.id, "all")}>
                    Practice all cards
                  </button>
                ) : null}
              </div>
              <ul class="study-cards">
                {subjectCards.map((card) => (
                  <li class="study-card-row" key={card.id}>
                    <div class="study-card-main">
                      <b>{card.front}</b>
                      <p>{card.back}</p>
                      <span class="dim">
                        {card.kind === "question" ? "Question" : "Flashcard"} · box {card.box + 1} ·{" "}
                        {card.dueAt <= now ? "Due now" : `Next ${new Date(card.dueAt).toLocaleDateString()}`}
                      </span>
                    </div>
                    <button
                      class="ghost study-danger"
                      type="button"
                      onClick={() => {
                        onChange(removeCard(data, card.id));
                        onNotice("Card removed.");
                      }}
                    >
                      Delete
                    </button>
                  </li>
                ))}
              </ul>
            </>
          )}
          <details class="study-paste study-card-add">
            <summary>Add a card</summary>
            <div class="study-paste-fields">
              <label class="study-field">
                <span>Prompt or question</span>
                <input
                  maxLength={MAX_CARD_FRONT}
                  placeholder="For example: What does the mitral valve do?"
                  value={newFront}
                  onInput={(event: any) => setNewFront(event.currentTarget.value)}
                />
              </label>
              <label class="study-field">
                <span>Answer</span>
                <textarea
                  rows={3}
                  maxLength={MAX_CARD_BACK}
                  placeholder="The answer you want to recall."
                  value={newBack}
                  onInput={(event: any) => setNewBack(event.currentTarget.value)}
                />
              </label>
              <label class="study-field">
                <span>Card type</span>
                <select
                  value={newCardKind}
                  onChange={(event: any) => setNewCardKind(event.currentTarget.value as "card" | "question")}
                >
                  <option value="card">Flashcard (show the answer)</option>
                  <option value="question">Question (type an answer first)</option>
                </select>
              </label>
              <button
                class="study-primary"
                type="button"
                disabled={!newFront.trim() || !newBack.trim()}
                onClick={createCard}
              >
                Add card
              </button>
            </div>
          </details>
        </section>

        <section class="study-section" aria-labelledby="study-subject-sessions-title">
          <div class="study-section-head">
            <h2 id="study-subject-sessions-title">Sessions</h2>
            <span class="dim">{subjectSessions.length}</span>
          </div>
          {subjectSessions.length === 0 ? (
            <p class="study-empty">No sessions recorded for this subject yet.</p>
          ) : (
            <ul class="study-sessions">
              {subjectSessions.slice(0, 10).map((session) => (
                <li class="study-session" key={session.id}>
                  <div class="study-session-main">
                    <b>{session.kind === "review" ? "Review" : "Focus"} · {formatDate(session.endedAt)}</b>
                    {session.notes ? <p>{session.notes}</p> : null}
                  </div>
                  <span class="study-session-time">{formatStudyDuration(session.seconds)}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}

export default StudyLibrary;
