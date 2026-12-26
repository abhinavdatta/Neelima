import { useRef, useState } from "preact/hooks";
import {
  MAX_CARD_BACK,
  MAX_CARD_FRONT,
  MAX_DOCUMENT_TEXT,
  addCard,
  addDocument,
  addSubject,
  cardStats,
  formatStudyDuration,
  removeSubject,
  startTimer,
  studyStats,
} from "./studyData";
import type { StudyData, StudyKind } from "./studyData";
import { deleteStudyFile, saveStudyFile } from "./studyFiles";
import { prepareStudyImport } from "./studyImport";
import {
  MAX_STUDY_FILE_BYTES,
  STUDY_ACCEPT,
  documentFormat,
  formatBadge,
  formatIcon,
  formatLabel,
  needsStoredBytes,
} from "./studyFormats";
import { Icon } from "../components/Icon";
import { StudyMenuTrigger, useStudyMenu } from "./StudyContextMenu";
import type { StudyMenuAction } from "./StudyContextMenu";
import { cardMenuActions, documentMenuActions, sessionMenuActions, subjectMenuActions } from "./studyMenu";
import type { StudyMenuDeps } from "./studyMenu";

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
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [pasteTitle, setPasteTitle] = useState("");
  const [pasteText, setPasteText] = useState("");
  const [newFront, setNewFront] = useState("");
  const [newBack, setNewBack] = useState("");
  const [newCardKind, setNewCardKind] = useState<"card" | "question">("card");
  const [confirmDeleteSubject, setConfirmDeleteSubject] = useState(false);
  const menu = useStudyMenu();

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
    setImporting(true);
    try {
      const existing = data.documents.filter((item) => item.subjectId === activeSubject.id);
      const prepared = await prepareStudyImport(file, existing);
      if (prepared.error) {
        onNotice(prepared.error, "warn");
        return;
      }
      if (prepared.duplicate) {
        onNotice(`“${prepared.duplicate.title}” is already in this subject. Opened the existing file.`);
        onOpenDocument(prepared.duplicate.id);
        return;
      }
      const format = prepared.format!;
      const title = prepared.title!;
      const added = addDocument(
        data,
        {
          subjectId: activeSubject.id,
          title,
          text: prepared.text!,
          kind: format === "pdf" ? "pdf" : "text",
          format,
          sourceName: prepared.sourceName,
          sourceSize: prepared.sourceSize,
        },
        Date.now(),
      );
      if (!commit(added)) return;
      const document = added.value;
      if (document && needsStoredBytes(format)) {
        try {
          await saveStudyFile(document.id, await file.arrayBuffer(), file.name);
        } catch {
          onNotice(`“${title}” was added, but its original file could not be stored. The extracted text is still usable.`, "warn");
        }
      }
      onNotice(
        prepared.truncated
          ? `Added “${title}”. The full file is shown; questions use the first ${MAX_DOCUMENT_TEXT.toLocaleString()} characters.`
          : `Added “${title}”.`,
      );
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

  const deps: StudyMenuDeps = {
    data,
    menu,
    onChange,
    onNotice,
    openSubject: (id) => onSelectSubject(id),
    openDocument: onOpenDocument,
    openConversation: () => undefined,
    openPractice: onPractice,
    onSubjectRemoved: (id) => {
      if (subjectId === id) onSelectSubject(null);
    },
  };
  const openContext = (event: any, key: string, title: string, actions: StudyMenuAction[]) => {
    event.preventDefault();
    event.stopPropagation();
    menu.openMenu({
      key,
      anchor: event.currentTarget as HTMLElement,
      title,
      actions,
      returnFocus: globalThis.document?.activeElement as HTMLElement | null,
    });
  };
  const onRowKey = (event: any, key: string, title: string, actions: StudyMenuAction[]) => {
    if (event.key === "ContextMenu" || (event.key === "F10" && event.shiftKey)) {
      openContext(event, key, title, actions);
    }
  };

  const deleteActiveSubject = () => {
    if (!activeSubject) return;
    for (const document of data.documents.filter((item) => item.subjectId === activeSubject.id)) {
      void deleteStudyFile(document.id);
    }
    onChange(removeSubject(data, activeSubject.id));
    setConfirmDeleteSubject(false);
    onSelectSubject(null);
    onNotice(`Removed “${activeSubject.name}” and its material.`);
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
                  const actions = subjectMenuActions(deps, subject);
                  return (
                    <article class="study-subject study-menu-row" key={subject.id} style={`--study-subject:${subject.color}`}>
                      <div
                        class="study-subject-head"
                        onContextMenu={(event: any) => openContext(event, `library:subject:${subject.id}`, subject.name, actions)}
                        onKeyDown={(event: any) => onRowKey(event, `library:subject:${subject.id}`, subject.name, actions)}
                      >
                        <span class="study-subject-dot" aria-hidden="true" />
                        <h3 class="study-subject-name">{subject.name}</h3>
                        <StudyMenuTrigger
                          menuKey={`library:subject:${subject.id}`}
                          label={subject.name}
                          getRequest={() => ({ title: subject.name, actions })}
                        />
                      </div>
                      <p class="study-subject-meta">
                        {documents === 1 ? "1 material" : `${documents} materials`} ·{" "}
                        {subjectCardCount === 1 ? "1 card" : `${subjectCardCount} cards`}
                        {subjectDueCount > 0 ? ` (${subjectDueCount} due)` : ""} ·{" "}
                        {formatStudyDuration(studied)} studied
                      </p>
                      <div class="study-subject-actions">
                        <button class="study-primary" type="button" onClick={() => onSelectSubject(subject.id)}>
                          Open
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
        <button class="study-back" type="button" onClick={() => onSelectSubject(null)}><Icon name="arrow-left" size={13} class="study-back-icon" /> All subjects</button>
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
          <span class="study-subject-bar-gap" />
          <button
            class={`ghost study-danger${confirmDeleteSubject ? " confirming" : ""}`}
            type="button"
            onClick={() => {
              if (!confirmDeleteSubject) {
                setConfirmDeleteSubject(true);
                return;
              }
              deleteActiveSubject();
            }}
          >
            {confirmDeleteSubject ? "Confirm delete subject" : "Delete subject"}
          </button>
          {confirmDeleteSubject ? (
            <button class="ghost" type="button" onClick={() => setConfirmDeleteSubject(false)}>Cancel</button>
          ) : null}
        </div>

        <section class="study-card" aria-labelledby="study-add-title">
          <div class="study-card-head">
            <div>
              <h2 id="study-add-title">Add material</h2>
              <p>
                PDF, DOCX, PPTX, XLSX, CSV, TXT, Markdown, JSON, RTF, ODT, ODP, ODS or images up to{" "}
                {Math.round(MAX_STUDY_FILE_BYTES / (1024 * 1024))} MB. Files stay on this computer; the first{" "}
                {MAX_DOCUMENT_TEXT.toLocaleString()} characters of text are used for questions and search.
              </p>
            </div>
          </div>
          <div class="study-import-row">
            <input
              ref={fileInputRef}
              class="study-import-input"
              type="file"
              aria-label="Import study material"
              accept={STUDY_ACCEPT}
              tabIndex={-1}
              onChange={(event: any) => void importFile(event.currentTarget.files?.[0] ?? null)}
            />
            <button type="button" class="ghost" onClick={() => fileInputRef.current?.click()}>
              <Icon name="folder" size={14} />
              Choose file
            </button>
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
              {subjectDocuments.map((document) => {
                const actions = documentMenuActions(deps, document);
                return (
                  <li
                    class="study-doc study-menu-row"
                    key={document.id}
                    onContextMenu={(event: any) => openContext(event, `library:document:${document.id}`, document.title, actions)}
                    onKeyDown={(event: any) => onRowKey(event, `library:document:${document.id}`, document.title, actions)}
                  >
                    <button class="study-doc-open" type="button" onClick={() => onOpenDocument(document.id)}>
                      <span class="study-doc-icon" aria-hidden="true">
                        <Icon name={formatIcon(documentFormat(document))} size={15} />
                      </span>
                      <b>{document.title}</b>
                      <span class="dim">
                        {formatLabel(documentFormat(document))}{document.kind === "pdf" && document.pages > 0 ? ` · ${document.pages} pages` : ""}{" "}
                        {document.text ? `· ${document.text.length.toLocaleString()} characters · ` : "· "}added {formatDate(document.addedAt)}
                      </span>
                      <span class="study-doc-badge">{formatBadge(documentFormat(document))}</span>
                    </button>
                    <StudyMenuTrigger
                      menuKey={`library:document:${document.id}`}
                      label={document.title}
                      getRequest={() => ({ title: document.title, actions })}
                    />
                  </li>
                );
              })}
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
                {subjectCards.map((card) => {
                  const actions = cardMenuActions(deps, card);
                  return (
                    <li
                      class="study-card-row study-menu-row"
                      key={card.id}
                      onContextMenu={(event: any) => openContext(event, `library:card:${card.id}`, card.front, actions)}
                      onKeyDown={(event: any) => onRowKey(event, `library:card:${card.id}`, card.front, actions)}
                    >
                      <div class="study-card-main">
                        <b>{card.front}</b>
                        <p>{card.back}</p>
                        <span class="dim">
                          {card.kind === "question" ? "Question" : "Flashcard"} · box {card.box + 1} ·{" "}
                          {card.dueAt <= now ? "Due now" : `Next ${new Date(card.dueAt).toLocaleDateString()}`}
                        </span>
                      </div>
                      <StudyMenuTrigger
                        menuKey={`library:card:${card.id}`}
                        label={card.front}
                        getRequest={() => ({ title: card.front, actions })}
                      />
                    </li>
                  );
                })}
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
              {subjectSessions.slice(0, 10).map((session) => {
                const actions = sessionMenuActions(deps, session);
                return (
                  <li
                    class="study-session study-menu-row"
                    key={session.id}
                    onContextMenu={(event: any) => openContext(event, `library:session:${session.id}`, "Study session", actions)}
                    onKeyDown={(event: any) => onRowKey(event, `library:session:${session.id}`, "Study session", actions)}
                  >
                    <div class="study-session-main">
                      <b>{session.kind === "review" ? "Review" : "Focus"} · {formatDate(session.endedAt)}</b>
                      {session.notes ? <p>{session.notes}</p> : null}
                    </div>
                    <span class="study-session-time">{formatStudyDuration(session.seconds)}</span>
                    <StudyMenuTrigger
                      menuKey={`library:session:${session.id}`}
                      label="Study session"
                      getRequest={() => ({ title: "Study session", actions })}
                    />
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}

export default StudyLibrary;
