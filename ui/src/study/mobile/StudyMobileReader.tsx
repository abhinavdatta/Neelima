import { useEffect, useRef, useState } from "preact/hooks";
import { Icon } from "../../components/Icon";
import { PdfReader } from "../PdfReader";
import { StudyDocumentView } from "../StudyDocumentView";
import { MAX_DOCUMENT_NOTES } from "../studyData";
import type { StudyDocument } from "../studyData";
import { documentFormat, formatLabel } from "../studyFormats";

/** Full-screen mobile reader. It keeps the existing reader actions and adds
 *  only real features: PDF/text reading, page and zoom controls, Ask AI,
 *  document Notes and Details. Highlights and annotations do not exist yet. */
export function StudyMobileReader({
  document,
  subjectName,
  page,
  zoom,
  cardCount,
  onPage,
  onZoom,
  onPages,
  onNotes,
  onBack,
  onAsk,
  onOpenLibrary,
}: {
  document: StudyDocument | null;
  subjectName: string;
  page: number;
  zoom: number;
  cardCount: number;
  onPage: (page: number) => void;
  onZoom: (zoom: number) => void;
  onPages: (count: number) => void;
  onNotes: (notes: string) => void;
  onBack: () => void;
  onAsk: (document: StudyDocument) => void;
  onOpenLibrary: () => void;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [panel, setPanel] = useState<"notes" | "details" | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const seenDocRef = useRef<string | null>(document?.id ?? null);
  const docFormat = document ? documentFormat(document) : null;
  const isPlainText = docFormat === "txt" || docFormat === "json";

  // Reset transient UI only when the document really changes. Comparing in
  // the effect body (instead of relying on deps alone) keeps a deferred
  // mount flush from clobbering state set by an immediate tap.
  useEffect(() => {
    const docId = document?.id ?? null;
    if (seenDocRef.current === docId) return;
    seenDocRef.current = docId;
    setMenuOpen(false);
    setPanel(null);
  }, [document?.id]);

  useEffect(() => {
    if (!menuOpen) return;
    const close = (event: Event) => {
      if (event instanceof KeyboardEvent) {
        if (event.key === "Escape") setMenuOpen(false);
        return;
      }
      const target = event.target as Node | null;
      // The button that opens the menu is inside menuRef. Ignore its
      // pointerdown: the click handler toggles the menu, and this listener
      // is added on the same tap, so closing here would fight the toggle.
      if (target && !menuRef.current?.contains(target)) setMenuOpen(false);
    };
    const id = globalThis.setTimeout(() => {
      globalThis.document.addEventListener("pointerdown", close);
    }, 0);
    globalThis.document.addEventListener("keydown", close);
    return () => {
      globalThis.clearTimeout(id);
      globalThis.document.removeEventListener("pointerdown", close);
      globalThis.document.removeEventListener("keydown", close);
    };
  }, [menuOpen]);

  useEffect(() => {
    if (!panel) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setPanel(null);
    };
    globalThis.document.addEventListener("keydown", onKey);
    return () => globalThis.document.removeEventListener("keydown", onKey);
  }, [panel]);

  return (
    <section class="study-m-reader" aria-label="Document reader">
      <header class="study-m-sub-head study-m-reader-head">
        <button type="button" class="study-m-icon-btn" aria-label="Back" onClick={onBack}>
          <Icon name="arrow-left" size={20} />
        </button>
        <div class="study-m-chat-head-main">
          <h1 title={document?.title ?? "Reader"}>{document?.title ?? "Reader"}</h1>
          <p class="study-m-chat-context">
            {document ? `${subjectName || "Study material"} · ${formatLabel(docFormat!)}` : "Study reader"}
          </p>
        </div>
        {document ? (
          <button type="button" class="study-m-ai-btn" aria-label="Ask AI about this document" onClick={() => onAsk(document)}>
            <Icon name="spark" size={17} /><span>Ask AI</span>
          </button>
        ) : null}
        {document ? (
          <div class="study-m-menu-wrap" ref={menuRef}>
            <button
              type="button"
              class="study-m-icon-btn"
              aria-label="More document actions"
              aria-haspopup="menu"
              aria-expanded={menuOpen}
              onClick={() => setMenuOpen((open) => !open)}
            >
              <Icon name="more" size={20} />
            </button>
            {menuOpen ? (
              <div class="study-m-menu" role="menu" aria-label="Document actions">
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMenuOpen(false);
                    setPanel("notes");
                  }}
                >
                  <Icon name="edit" size={17} /> Notes
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMenuOpen(false);
                    setPanel("details");
                  }}
                >
                  <Icon name="info" size={17} /> Details
                </button>
              </div>
            ) : null}
          </div>
        ) : null}
      </header>

      {!document ? (
        <div class="study-m-reader-empty">
          <span class="study-m-empty-icon" aria-hidden="true"><Icon name="file" size={28} /></span>
          <h2>No document open</h2>
          <p>Choose a document from Library to start reading.</p>
          <button class="study-m-primary" type="button" onClick={onOpenLibrary}>Open Library</button>
        </div>
      ) : (
        <>
          <div class="study-m-reader-tools">
            {document.kind === "pdf" && document.pages > 0 ? (
              <div class="study-pager study-m-pager" role="group" aria-label="Pages">
                <button
                  type="button"
                  aria-label="Previous page"
                  disabled={page <= 1}
                  onClick={() => onPage(Math.max(1, page - 1))}
                >
                  <Icon name="chevron-left" size={17} />
                </button>
                <input
                  type="number"
                  aria-label="Page number"
                  inputMode="numeric"
                  min={1}
                  max={document.pages}
                  value={page}
                  onChange={(event: any) => {
                    const next = Number(event.currentTarget.value);
                    if (Number.isFinite(next)) onPage(Math.min(document.pages, Math.max(1, Math.round(next))));
                  }}
                />
                <span>of {document.pages}</span>
                <button
                  type="button"
                  aria-label="Next page"
                  disabled={page >= document.pages}
                  onClick={() => onPage(Math.min(document.pages, page + 1))}
                >
                  <Icon name="chevron-right" size={17} />
                </button>
              </div>
            ) : (
              <span class="study-m-reader-kind">{formatLabel(docFormat!)}</span>
            )}
            <div class="study-m-zoom" role="group" aria-label="Zoom">
              <button
                type="button"
                aria-label="Zoom out"
                onClick={() => onZoom(Math.max(0.5, Math.round((zoom - 0.1) * 10) / 10))}
              >
                −
              </button>
              <span aria-live="polite">{Math.round(zoom * 100)}%</span>
              <button
                type="button"
                aria-label="Zoom in"
                onClick={() => onZoom(Math.min(2.5, Math.round((zoom + 0.1) * 10) / 10))}
              >
                +
              </button>
            </div>
          </div>

          <div class="study-m-reader-body">
            {document.kind === "pdf" ? (
              <div class="study-page-scroll study-m-pdf-scroll">
                <PdfReader documentId={document.id} page={page} zoom={zoom} onPages={onPages} />
              </div>
            ) : isPlainText ? (
              <article class="study-m-text-page" style={`font-size:${Math.max(14, Math.min(25, 16 * zoom))}px`}>
                {document.text.split(/\n{2,}/).slice(0, 600).map((paragraph, index) => (
                  <p key={index}>{paragraph}</p>
                ))}
              </article>
            ) : (
              <StudyDocumentView
                key={document.id}
                document={document}
                zoom={zoom}
                page={page}
                sheetIndex={0}
                onPage={onPage}
                onPages={onPages}
                onSheetIndex={() => undefined}
                onZoom={onZoom}
              />
            )}
          </div>
        </>
      )}

      {document && panel === "notes" ? (
        <section class="study-m-panel-screen" role="dialog" aria-modal="true" aria-label="Document notes">
          <header class="study-m-sub-head">
            <button type="button" class="study-m-icon-btn" aria-label="Close notes" onClick={() => setPanel(null)}>
              <Icon name="arrow-left" size={20} />
            </button>
            <div class="study-m-chat-head-main">
              <h1>Notes</h1>
              <p class="study-m-chat-context">{document.title}</p>
            </div>
          </header>
          <div class="study-m-panel-body">
            <p class="study-m-muted-line">These notes stay on this device and are saved with this document.</p>
            <label class="study-field study-m-notes-field">
              <span>Your notes</span>
              <textarea
                rows={14}
                maxLength={MAX_DOCUMENT_NOTES}
                value={document.notes}
                placeholder="Write what matters here: a definition, a page to revisit, a question for later."
                onInput={(event: any) => onNotes(event.currentTarget.value)}
              />
            </label>
            <p class="study-m-dim">
              {document.notes.length.toLocaleString()} of {MAX_DOCUMENT_NOTES.toLocaleString()} characters
            </p>
            <button class="study-m-primary study-m-wide" type="button" onClick={() => setPanel(null)}>
              Done
            </button>
          </div>
        </section>
      ) : null}

      {document && panel === "details" ? (
        <section class="study-m-panel-screen" role="dialog" aria-modal="true" aria-label="Document details">
          <header class="study-m-sub-head">
            <button type="button" class="study-m-icon-btn" aria-label="Close details" onClick={() => setPanel(null)}>
              <Icon name="arrow-left" size={20} />
            </button>
            <div class="study-m-chat-head-main">
              <h1>Details</h1>
              <p class="study-m-chat-context">{document.title}</p>
            </div>
          </header>
          <div class="study-m-panel-body">
            <dl class="study-details study-m-details">
              <dt>Title</dt><dd>{document.title}</dd>
              <dt>Subject</dt><dd>{subjectName || "No subject"}</dd>
              <dt>Type</dt><dd>{formatLabel(docFormat!)}</dd>
              {document.kind === "pdf" ? (
                <><dt>Pages</dt><dd>{document.pages > 0 ? document.pages : "Not opened yet"}</dd></>
              ) : null}
              <dt>Text</dt><dd>{document.text.length.toLocaleString()} characters</dd>
              <dt>Added</dt><dd>{new Date(document.addedAt).toLocaleDateString()}</dd>
              <dt>Cards</dt><dd>{cardCount === 1 ? "1 card" : `${cardCount} cards`}</dd>
            </dl>
            <button class="study-m-primary study-m-wide" type="button" onClick={() => setPanel(null)}>Done</button>
          </div>
        </section>
      ) : null}
    </section>
  );
}

export default StudyMobileReader;
