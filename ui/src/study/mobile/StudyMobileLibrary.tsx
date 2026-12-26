import { useRef, useState } from "preact/hooks";
import { Icon } from "../../components/Icon";
import { StudyMenuTrigger, useStudyMenu } from "../StudyContextMenu";
import type { StudyMenuAction } from "../StudyContextMenu";
import { cardMenuActions, documentMenuActions, sessionMenuActions, subjectMenuActions } from "../studyMenu";
import type { StudyMenuDeps } from "../studyMenu";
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
  studyStats,
} from "../studyData";
import type { StudyData, StudyKind } from "../studyData";
import { deleteStudyFile, saveStudyFile } from "../studyFiles";
import { prepareStudyImport } from "../studyImport";
import {
  MAX_STUDY_FILE_BYTES,
  STUDY_ACCEPT,
  documentFormat,
  formatLabel,
  formatIcon,
  needsStoredBytes,
} from "../studyFormats";

const formatDate = (timestamp: number) => new Date(timestamp).toLocaleDateString();

/** Mobile Library: subjects, materials, notes entry, cards and per-subject
 *  sessions in touch-first cards. It uses the same Study rules, limits, file
 *  store and callbacks as the desktop Library. */
export function StudyMobileLibrary({
  data,
  subjectId,
  onChange,
  onNotice,
  onSelectSubject,
  onOpenDocument,
  onPractice,
  onStartFocus,
  onOpenSearch,
}: {
  data: StudyData;
  subjectId: string | null;
  onChange: (next: StudyData | ((data: StudyData) => StudyData)) => StudyData;
  onNotice: (text: string, tone?: "ok" | "warn") => void;
  onSelectSubject: (subjectId: string | null) => void;
  onOpenDocument: (documentId: string) => void;
  onPractice: (subjectId: string, mode: "due" | "all") => void;
  onStartFocus: (subjectId: string) => void;
  onOpenSearch: () => void;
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

  if (!activeSubject) {
    return (
      <div class="study-m-scroll study-m-library">
        <header class="study-m-page-head">
          <div>
            <p class="study-m-eyebrow">LIBRARY</p>
            <h1>Library</h1>
          </div>
          <button type="button" class="study-m-icon-btn study-m-search-trigger" aria-label="Search study space" title="Search" onClick={onOpenSearch}>
            <Icon name="search" size={20} />
          </button>
        </header>
        <p class="study-m-lede">
          Group material by subject. Open a file to read it, or ask about it in a conversation.
        </p>

        <section class="study-m-card" aria-labelledby="study-m-add-subject-title">
          <div class="study-m-section-head">
            <h2 id="study-m-add-subject-title">Add a subject</h2>
            <span class="study-m-dim">{stats.subjectCount} of 40</span>
          </div>
          <form class="study-m-subject-form" onSubmit={createSubject}>
            <input
              aria-label="New subject name"
              placeholder="For example Human Anatomy"
              maxLength={80}
              value={newSubject}
              onInput={(event: any) => setNewSubject(event.currentTarget.value)}
            />
            <button class="study-m-primary" type="submit">Add subject</button>
          </form>
        </section>

        <section class="study-m-section" aria-labelledby="study-m-subjects-title">
          <div class="study-m-section-head">
            <h2 id="study-m-subjects-title">Subjects</h2>
            <span class="study-m-dim">{stats.documentCount === 1 ? "1 material" : `${stats.documentCount} materials`}</span>
          </div>
          {data.subjects.length === 0 ? (
            <div class="study-m-empty">
              <p>No subjects yet. Add one above, then import your notes or a textbook chapter.</p>
            </div>
          ) : (
            <ul class="study-m-subject-list">
              {data.subjects.map((subject) => {
                const documents = data.documents.filter((document) => document.subjectId === subject.id).length;
                const totals = cards.perSubject[subject.id] ?? { total: 0, due: 0 };
                const studied = stats.subjectTotals[subject.id] ?? 0;
                const actions = subjectMenuActions(deps, subject);
                const menuKey = `mlibrary:subject:${subject.id}`;
                return (
                  <li
                    class="study-m-card study-m-subject-row study-menu-row"
                    key={subject.id}
                    style={`--study-subject:${subject.color}`}
                    onContextMenu={(event: any) => openContext(event, menuKey, subject.name, actions)}
                    onKeyDown={(event: any) => onRowKey(event, menuKey, subject.name, actions)}
                  >
                    <button
                      type="button"
                      class="study-m-subject-open"
                      onClick={() => onSelectSubject(subject.id)}
                    >
                      <span class="study-m-subject-dot" aria-hidden="true" />
                      <span class="study-m-row-main">
                        <b>{subject.name}</b>
                        <small>
                          {documents === 1 ? "1 material" : `${documents} materials`} ·{" "}
                          {totals.total === 1 ? "1 card" : `${totals.total} cards`}
                          {totals.due > 0 ? ` (${totals.due} due)` : ""}
                          {studied > 0 ? ` · ${formatStudyDuration(studied)}` : ""}
                        </small>
                      </span>
                      <Icon name="chevron-right" size={17} />
                    </button>
                    <StudyMenuTrigger
                      menuKey={menuKey}
                      label={subject.name}
                      getRequest={() => ({ title: subject.name, actions })}
                    />
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>
    );
  }

  const subjectDocuments = data.documents.filter((document) => document.subjectId === activeSubject.id);
  const subjectCards = data.cards.filter((card) => card.subjectId === activeSubject.id);
  const subjectCardTotals = cards.perSubject[activeSubject.id] ?? { total: 0, due: 0 };
  const subjectSessions = data.sessions.filter((session) => session.subjectId === activeSubject.id);

  return (
    <div class="study-m-scroll study-m-library" style={`--study-subject:${activeSubject.color}`}>
      <button class="study-m-back" type="button" onClick={() => onSelectSubject(null)}>
        <Icon name="arrow-left" size={16} /> All subjects
      </button>
      <header class="study-m-subject-hero">
        <span class="study-m-subject-dot" aria-hidden="true" />
        <div>
          <p class="study-m-eyebrow">SUBJECT</p>
          <h1>{activeSubject.name}</h1>
          <p class="study-m-muted-line">
            {subjectDocuments.length === 1 ? "1 material" : `${subjectDocuments.length} materials`} ·{" "}
            {formatStudyDuration(stats.subjectTotals[activeSubject.id] ?? 0)} studied
          </p>
        </div>
      </header>

      <div class="study-m-inline-actions study-m-subject-actions">
        <button class="study-m-primary" type="button" onClick={() => onStartFocus(activeSubject.id)}>
          <Icon name="clock" size={17} /> Start focus session
        </button>
        <button class="study-m-secondary" type="button" onClick={() => onPractice(activeSubject.id, "due")}>
          {subjectCardTotals.due > 0 ? `Practice ${subjectCardTotals.due} due` : "Practice all cards"}
        </button>
      </div>

      <div class="study-m-inline-actions">
        <button
          class="study-m-secondary study-danger"
          type="button"
          onClick={() => {
            if (!confirmDeleteSubject) {
              setConfirmDeleteSubject(true);
              return;
            }
            for (const document of subjectDocuments) void deleteStudyFile(document.id);
            onChange(removeSubject(data, activeSubject.id));
            setConfirmDeleteSubject(false);
            onSelectSubject(null);
            onNotice(`Removed “${activeSubject.name}” and its material.`);
          }}
        >
          {confirmDeleteSubject ? "Confirm delete subject" : "Delete subject"}
        </button>
        {confirmDeleteSubject ? (
          <button class="study-m-secondary" type="button" onClick={() => setConfirmDeleteSubject(false)}>Cancel</button>
        ) : null}
      </div>

      <details class="study-m-card study-m-add">
        <summary><span><Icon name="add" size={17} /> Add material</span><small>PDF, Word, Slides, Sheets, images</small></summary>
        <div class="study-m-add-body">
          <p class="study-m-muted-line">
            Files up to {Math.round(MAX_STUDY_FILE_BYTES / (1024 * 1024))} MB. Files stay on this computer; the first{" "}
            {MAX_DOCUMENT_TEXT.toLocaleString()} characters of text are used for questions and search.
          </p>
          <input
            ref={fileInputRef}
            class="study-m-file-input"
            type="file"
            aria-label="Import study material"
            accept={STUDY_ACCEPT}
            tabIndex={-1}
            onChange={(event: any) => {
              const file = event.currentTarget.files?.[0] ?? null;
              void importFile(file);
              event.currentTarget.value = "";
            }}
          />
          <button class="study-m-secondary study-m-file-btn" type="button" onClick={() => fileInputRef.current?.click()}>
            <Icon name="folder" size={17} /> Choose a file
          </button>
          {importing ? <span class="study-m-dim" role="status">Reading the file…</span> : null}
          <details class="study-m-paste">
            <summary>Paste text instead</summary>
            <div class="study-m-add-body">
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
              <span class="study-m-dim">
                {pasteText.length.toLocaleString()} of {MAX_DOCUMENT_TEXT.toLocaleString()} characters
              </span>
              <button class="study-m-primary" type="button" disabled={!pasteText.trim()} onClick={addPasted}>
                Add pasted material
              </button>
            </div>
          </details>
        </div>
      </details>

      <section class="study-m-section" aria-labelledby="study-m-materials-title">
        <div class="study-m-section-head">
          <h2 id="study-m-materials-title">Materials</h2>
          <span class="study-m-dim">{subjectDocuments.length}</span>
        </div>
        {subjectDocuments.length === 0 ? (
          <div class="study-m-empty">
            <p>No material yet. Open Add material above to import a file or paste text.</p>
          </div>
        ) : (
          <ul class="study-m-doc-list">
            {subjectDocuments.map((document) => {
              const actions = documentMenuActions(deps, document);
              const menuKey = `mlibrary:document:${document.id}`;
              return (
                <li
                  class="study-m-card study-m-doc-row study-menu-row"
                  key={document.id}
                  onContextMenu={(event: any) => openContext(event, menuKey, document.title, actions)}
                  onKeyDown={(event: any) => onRowKey(event, menuKey, document.title, actions)}
                >
                  <button class="study-m-doc-open" type="button" onClick={() => onOpenDocument(document.id)}>
                    <span class="study-m-row-icon" aria-hidden="true"><Icon name={formatIcon(documentFormat(document))} size={18} /></span>
                    <span class="study-m-row-main">
                      <b>{document.title}</b>
                      <small>
                        {formatLabel(documentFormat(document))}{document.kind === "pdf" && document.pages > 0 ? ` · ${document.pages} pages` : ""}{" "}
                        {document.text ? `· ${document.text.length.toLocaleString()} characters · ` : "· "}added {formatDate(document.addedAt)}
                      </small>
                    </span>
                    <Icon name="chevron-right" size={17} />
                  </button>
                  <StudyMenuTrigger
                    menuKey={menuKey}
                    label={document.title}
                    getRequest={() => ({ title: document.title, actions })}
                  />
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section class="study-m-section" aria-labelledby="study-m-cards-title">
        <div class="study-m-section-head">
          <h2 id="study-m-cards-title">Cards and questions</h2>
          <span class="study-m-dim">
            {subjectCardTotals.total === 1 ? "1 card" : `${subjectCardTotals.total} cards`} · {subjectCardTotals.due} due
          </span>
        </div>
        {subjectCards.length === 0 ? (
          <div class="study-m-empty">
            <p>No cards yet. Add a prompt and its answer below, then practice them. A question card first asks you to type an answer.</p>
          </div>
        ) : (
          <>
            <div class="study-m-inline-actions study-m-card-practice">
              <button class="study-m-primary" type="button" onClick={() => onPractice(activeSubject.id, "due")}>
                {subjectCardTotals.due > 0 ? `Practice ${subjectCardTotals.due} due` : "Practice all cards"}
              </button>
              {subjectCardTotals.due > 0 ? (
                <button class="study-m-secondary" type="button" onClick={() => onPractice(activeSubject.id, "all")}>
                  Practice all cards
                </button>
              ) : null}
            </div>
            <ul class="study-m-card-list">
              {subjectCards.map((card) => {
                const actions = cardMenuActions(deps, card);
                const menuKey = `mlibrary:card:${card.id}`;
                return (
                  <li
                    class="study-m-card study-m-card-row study-menu-row"
                    key={card.id}
                    onContextMenu={(event: any) => openContext(event, menuKey, card.front, actions)}
                    onKeyDown={(event: any) => onRowKey(event, menuKey, card.front, actions)}
                  >
                    <div class="study-m-row-main">
                      <b>{card.front}</b>
                      <p>{card.back}</p>
                      <small>
                        {card.kind === "question" ? "Question" : "Flashcard"} · box {card.box + 1} ·{" "}
                        {card.dueAt <= now ? "Due now" : `Next ${new Date(card.dueAt).toLocaleDateString()}`}
                      </small>
                    </div>
                    <StudyMenuTrigger
                      menuKey={menuKey}
                      label={card.front}
                      getRequest={() => ({ title: card.front, actions })}
                    />
                  </li>
                );
              })}
            </ul>
          </>
        )}
        <details class="study-m-card study-m-add study-m-card-add">
          <summary><span><Icon name="add" size={17} /> Add a card</span></summary>
          <div class="study-m-add-body">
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
              class="study-m-primary"
              type="button"
              disabled={!newFront.trim() || !newBack.trim()}
              onClick={createCard}
            >
              Add card
            </button>
          </div>
        </details>
      </section>

      <section class="study-m-section" aria-labelledby="study-m-subject-sessions-title">
        <div class="study-m-section-head">
          <h2 id="study-m-subject-sessions-title">Sessions</h2>
          <span class="study-m-dim">{subjectSessions.length}</span>
        </div>
        {subjectSessions.length === 0 ? (
          <div class="study-m-empty"><p>No sessions recorded for this subject yet.</p></div>
        ) : (
          <ul class="study-m-session-list">
            {subjectSessions.slice(0, 10).map((session) => {
              const actions = sessionMenuActions(deps, session);
              const menuKey = `mlibrary:session:${session.id}`;
              return (
                <li
                  class="study-m-session study-menu-row"
                  key={session.id}
                  onContextMenu={(event: any) => openContext(event, menuKey, "Study session", actions)}
                  onKeyDown={(event: any) => onRowKey(event, menuKey, "Study session", actions)}
                >
                  <div class="study-m-session-main">
                    <b>{session.kind === "review" ? "Review" : "Focus"} · {formatDate(session.endedAt)}</b>
                    {session.notes ? <p>{session.notes}</p> : null}
                  </div>
                  <span class="study-m-session-time">{formatStudyDuration(session.seconds)}</span>
                  <StudyMenuTrigger
                    menuKey={menuKey}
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
  );
}

export default StudyMobileLibrary;
