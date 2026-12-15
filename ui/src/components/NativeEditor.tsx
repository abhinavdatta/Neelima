// Native CodeMirror 6 editor for the file-review surface.
// Thin Preact glue over editorHost.ts: the document text remains the caller's
// draft state, so the existing DiffModal review gate and ui_file_save flow are
// untouched. One instance stays mounted per open document tab (FileTree keeps
// inactive tabs hidden-but-mounted, which preserves cursor/selection/scroll
// inside the view itself); each instance is destroyed on unmount. Focus is
// claimed only when the tab becomes visible, lazy-loaded because CodeMirror
// (and every language pack) lives in its own chunks.
import { useEffect, useRef, useState } from "preact/hooks";
import { Icon } from "./Icon";
import { createEditorHost, shouldClaimEditorFocus } from "../editorHost";
import type { EditorHostHandle } from "../editorHost";

export interface NativeEditorProps {
  path: string;
  /** The exact full on-disk text (or current draft) — complete file only. */
  value: string;
  /** User edits flow here into the existing draft state (review gate unchanged). */
  onInput: (text: string) => void;
  /** Whether this document's tab is active; only then may the view take focus. */
  visible?: boolean;
  readOnly?: boolean;
  /** Publishes the live caret for the application status bar. */
  onCursor?: (position: { line: number; column: number }) => void;
  /** True when the caller's draft differs from the reviewed baseline. */
  dirty?: boolean;
  /** Editor Settings: seed soft wrap for this document. */
  wordWrap?: boolean;
  /** Editor Settings: show the line-number gutter. */
  lineNumbers?: boolean;
  /** Opens the existing review-and-save flow; never writes directly. */
  onSave?: () => void;
}

const LANGUAGE_LABELS: Record<string, string> = {
  javascript: "TypeScript",
  rust: "Rust",
  python: "Python",
  json: "JSON",
  html: "HTML",
  css: "CSS",
  markdown: "Markdown",
};

export function NativeEditor(props: NativeEditorProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const handleRef = useRef<EditorHostHandle | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [language, setLanguage] = useState("Plain text");
  const [wrapped, setWrapped] = useState(false);
  const focusedVisible = useRef(false);

  useEffect(() => {
    let disposed = false;
    const host = hostRef.current;
    if (!host) return;
    // Creating the view is async; remember where focus was so a deliberate move
    // (a dialog, another control) made while the chunks load is not overridden.
    const activeAtStart = typeof document === "undefined" ? null : document.activeElement;
    (async () => {
      try {
        const handle = await createEditorHost(host, {
          path: props.path,
          value: props.value,
          readOnly: props.readOnly,
          onInput: props.onInput,
          onCursor: props.onCursor,
          wordWrap: props.wordWrap,
          lineNumbers: props.lineNumbers,
        });
        if (disposed) {
          handle.destroy();
          return;
        }
        handleRef.current = handle;
        setLanguage(LANGUAGE_LABELS[handle.languageId ?? ""] ?? "Plain text");
        // Editor Settings seeds the wrap state. Only when it is unset does the
        // phone-width safeguard apply: long source lines would otherwise run
        // off-screen with no horizontal affordance. The toolbar can undo either.
        setWrapped(handle.isWrapped());
        if (props.wordWrap === undefined && window.innerWidth < 720 && !props.readOnly && handle.toggleWrap()) setWrapped(true);
        if (props.visible && shouldClaimEditorFocus(activeAtStart, host)) {
          handle.focus();
          focusedVisible.current = true;
        }
      } catch (error) {
        setFailed(String(error));
      }
    })();
    return () => {
      disposed = true;
      handleRef.current?.destroy();
      handleRef.current = null;
    };
    // Mount stays per document; edits sync through the effects below, never
    // through remounting, so tab switches never rebuild the editor.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.path, props.readOnly]);

  // Activation: claim focus exactly once per activation; hidden documents
  // never steal focus.
  useEffect(() => {
    if (!props.visible) { focusedVisible.current = false; return; }
    if (focusedVisible.current) return;
    const handle = handleRef.current;
    if (handle) {
      handle.focus();
      focusedVisible.current = true;
    }
  }, [props.visible, props.path]);

  // External value changes (cancel/revert/save-routed text) replace the
  // document; user edits arrive through onInput and must not round-trip back.
  useEffect(() => {
    const handle = handleRef.current;
    if (handle && handle.view.state.doc.toString() !== props.value) {
      handle.setText(props.value);
    }
  }, [props.value]);

  const run = (command: "undo" | "redo" | "search") => {
    const handle = handleRef.current;
    if (!handle) return;
    if (command === "undo") void handle.undo();
    else if (command === "redo") void handle.redo();
    else void handle.openSearch();
  };

  const toggleWrap = () => {
    const handle = handleRef.current;
    if (!handle) return;
    setWrapped(handle.toggleWrap());
  };

  if (failed) {
    return (
      <div class="file-editor-host file-editor-fallback" role="alert">
        <p>CodeMirror failed to load; editing stays available in plain text.</p>
      </div>
    );
  }
  return (
    <div class="native-editor">
      <div class="ne-toolbar" role="toolbar" aria-label={`Editor commands for ${props.path}`}>
        <div class="ne-toolbar-group">
          <button type="button" class="ne-tool" title="Undo (Ctrl+Z)" aria-label="Undo" onClick={() => run("undo")}>
            <Icon name="undo" size={15} />
          </button>
          <button type="button" class="ne-tool" title="Redo (Ctrl+Y)" aria-label="Redo" onClick={() => run("redo")}>
            <Icon name="redo" size={15} />
          </button>
        </div>
        <span class="ne-rule" aria-hidden="true" />
        <div class="ne-toolbar-group">
          <button type="button" class="ne-tool" title="Find (Ctrl+F)" aria-label="Find in file" onClick={() => run("search")}>
            <Icon name="search" size={15} />
          </button>
          <button
            type="button"
            class={`ne-tool${wrapped ? " active" : ""}`}
            title={wrapped ? "Disable word wrap" : "Enable word wrap"}
            aria-label="Toggle word wrap"
            aria-pressed={wrapped}
            onClick={toggleWrap}
          >
            <Icon name="wrap" size={15} />
          </button>
        </div>
        <span class="ne-language">{language}</span>
        <span class={`ne-state${props.dirty ? " dirty" : ""}`}>{props.dirty ? "Unsaved draft" : "Saved"}</span>
        {props.onSave ? (
          <button
            type="button"
            class="ne-save"
            disabled={!props.dirty}
            onClick={props.onSave}
            title="Review the diff before writing"
          >
            <Icon name="save" size={14} />
            <span>{props.dirty ? "Review & save" : "Saved"}</span>
          </button>
        ) : null}
      </div>
      <div class="file-editor-host" ref={hostRef} />
    </div>
  );
}

export default NativeEditor;
