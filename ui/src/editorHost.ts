// Framework-free CodeMirror host controller for the native editor.
// One EditorView per open document; the document text stays the single source
// of truth in the caller (FileTree's draft), which keeps the existing
// diff-gated save flow byte-for-byte: the editor never writes anything itself.
import type { Extension } from "@codemirror/state";
import { buildEditorExtensions, languageIdForFilename, loadLanguageSupport } from "./editorSetup.ts";

export interface EditorHostHandle {
  view: import("@codemirror/view").EditorView;
  languageId: ReturnType<typeof languageIdForFilename>;
  /** Replace the whole document (external value change, e.g. cancel/revert). */
  setText(text: string): void;
  focus(): void;
  undo(): Promise<void>;
  redo(): Promise<void>;
  openSearch(): Promise<void>;
  /** Toggle soft wrapping and return the new state. */
  toggleWrap(): boolean;
  /** Current wrap state (seeded from Editor Settings, not guessed). */
  isWrapped(): boolean;
  destroy(): void;
}

export interface EditorHostOptions {
  path: string;
  value: string;
  readOnly?: boolean;
  /** Called with the current text whenever the user edits the document. */
  onInput: (text: string) => void;
  /** Called with the caret's 1-based line/column after a selection change. */
  onCursor?: (position: { line: number; column: number }) => void;
  /** Editor Settings: initial soft-wrap state. */
  wordWrap?: boolean;
  /** Editor Settings: gutter visibility. */
  lineNumbers?: boolean;
}

/**
 * Whether a lazily-created editor may take focus once it finishes loading.
 *
 * Creating the view is asynchronous (CodeMirror and its language pack are
 * separate chunks), so by the time it is ready the user may have moved focus on
 * purpose — cancelling a close prompt, tabbing to another control, opening a
 * dialog. Focus is claimed when the editor is the obvious destination: nothing
 * is focused, focus has not moved since creation began, or it is already inside
 * the editor pane. Otherwise the explicit move wins and the editor stays put.
 */
export function shouldClaimEditorFocus(
  activeAtStart: Element | null | undefined,
  host: Element | null | undefined,
): boolean {
  const doc = globalThis.document;
  if (!doc) return false;
  const active = doc.activeElement as HTMLElement | null;
  if (!active || active === doc.body) return true;
  if (active === activeAtStart) return true;
  if (host && (host === active || host.contains(active))) return true;
  return !!(active.closest?.(".fw-editor") ?? active.closest?.(".native-editor"));
}

/**
 * Create an editor host inside `host`. The returned handle must eventually be
 * `destroy()`ed; `destroy()` disposes the EditorView and everything attached
 * to it, and clears the host container.
 */
export async function createEditorHost(
  host: HTMLElement,
  options: EditorHostOptions,
): Promise<EditorHostHandle> {
  const { EditorState, Compartment } = await import("@codemirror/state");
  const { EditorView } = await import("@codemirror/view");

  const languageId = languageIdForFilename(options.path);
  // Soft wrapping is a view preference, not a document edit. A compartment
  // lets the toolbar reconfigure it without rebuilding the editor or the draft.
  const wrapCompartment = new Compartment();
  let wrapped = options.wordWrap === true;

  // External value syncs (cancel/revert) are marked so the listener never
  // echoes them back as user edits — a reverted draft must stay reverted.
  let insideExternalSync = false;
  const reportCursor = (state: any) => {
    if (!options.onCursor) return;
    const head = state.selection.main.head as number;
    const line = state.doc.lineAt(head);
    options.onCursor({ line: line.number, column: head - line.from + 1 });
  };
  const listener = EditorView.updateListener.of((update: any) => {
    if (update.selectionSet || update.focusChanged) reportCursor(update.state);
    if (!update.docChanged || insideExternalSync) return;
    options.onInput(update.state.doc.toString());
  });

  const base = await buildEditorExtensions({
    readOnly: options.readOnly,
    ariaLabel: `Editing ${options.path}`,
    lineNumbers: options.lineNumbers,
  });
  const language = await loadLanguageSupport(languageId);
  const extensions: Extension[] = language ? [...base, language] : base;
  extensions.push(
    wrapCompartment.of(wrapped ? [EditorView.lineWrapping] : []),
    listener,
  );

  const view = new EditorView({
    state: EditorState.create({ doc: options.value, extensions }),
    parent: host,
  });

  reportCursor(view.state);

  // Reachable handle for tests/labels: the contenteditable element.
  const content = host.querySelector(".cm-content") as HTMLElement | null;
  if (content && !content.id) content.id = "neelima-native-editor-content";
  if (content) content.setAttribute("role", "textbox");

  return {
    view,
    languageId,
    setText(text: string): void {
      insideExternalSync = true;
      try {
        view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: text } });
      } finally {
        insideExternalSync = false;
      }
    },
    focus(): void {
      view.focus();
    },
    async undo(): Promise<void> {
      const { undo } = await import("@codemirror/commands");
      undo(view);
      view.focus();
    },
    async redo(): Promise<void> {
      const { redo } = await import("@codemirror/commands");
      redo(view);
      view.focus();
    },
    async openSearch(): Promise<void> {
      const { openSearchPanel } = await import("@codemirror/search");
      openSearchPanel(view);
    },
    isWrapped(): boolean {
      return wrapped;
    },
    toggleWrap(): boolean {
      wrapped = !wrapped;
      view.dispatch({
        effects: wrapCompartment.reconfigure(wrapped ? [EditorView.lineWrapping] : []),
      });
      view.focus();
      return wrapped;
    },
    destroy(): void {
      view.destroy();
      host.innerHTML = "";
    },
  };
}
