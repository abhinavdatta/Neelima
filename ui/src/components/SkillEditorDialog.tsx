// Phase 3S-2: bounded editor for app-level local skills.
// Rust owns validation, paths and the atomic write; this dialog only edits the
// text it is given and shows the server's refusal verbatim. It never accepts
// GitHub skills and never writes outside the skill's own folder.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "preact/hooks";
import { cmd } from "../tauri";
import { Button, ConfirmDialog, IconButton } from "./ui";
import { trapTab } from "../focusTrap";
import {
  LOCAL_SKILL_LIMITS,
  composeSkillMarkdown,
  localSkillFileAllowed,
  localSkillProblem,
  skillMarkdownName,
} from "../skills";
import type { Skill } from "../skills";

export interface SkillEditorDialogProps {
  open: boolean;
  /** null opens the create form; a local skill opens its files for editing. */
  skill: Skill | null;
  onClose: () => void;
  onSaved: () => void;
}

const STARTER_BODY = "Describe when this skill applies and what Neelima should do.";

// Tauri rejects with a string; a thrown Error is only possible in tests.
const errorText = (error: unknown) => (error instanceof Error ? error.message : String(error));

export function SkillEditorDialog(props: SkillEditorDialogProps) {
  const { open, skill, onClose, onSaved } = props;
  const [phase, setPhase] = useState<"create" | "edit">("create");
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [body, setBody] = useState("");
  const [files, setFiles] = useState<Record<string, string>>({});
  const [active, setActive] = useState("SKILL.md");
  const [newPath, setNewPath] = useState("");
  const [skillId, setSkillId] = useState("");
  const [expected, setExpected] = useState(0);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [discard, setDiscard] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);

  const dialog = useRef<HTMLDivElement | null>(null);
  const nameRef = useRef<HTMLInputElement | null>(null);
  const editorRef = useRef<HTMLTextAreaElement | null>(null);
  const opener = useRef<HTMLElement | null>(null);

  const reset = () => {
    setError(null);
    setDirty(false);
    setNewPath("");
    setBusy(false);
    setDiscard(false);
    setConfirmDelete(null);
    setActive("SKILL.md");
  };

  useEffect(() => {
    if (!open) return;
    reset();
    if (!skill) {
      setPhase("create");
      setSkillId("");
      setName("");
      setDescription("");
      setBody("");
      setFiles({});
      setExpected(0);
      return;
    }
    let cancelled = false;
    setPhase("edit");
    setSkillId(skill.id);
    setExpected(skill.updated_at ?? 0);
    setFiles({});
    setBusy(true);
    (async () => {
      try {
        const listed = await cmd.skillLocalFiles(skill.id);
        const loaded = await Promise.all(
          listed.map(async (file) => [file.path, await cmd.skillFileRead(skill.id, file.path)] as const),
        );
        if (cancelled) return;
        const map: Record<string, string> = {};
        for (const [path, content] of loaded) map[path] = content;
        setFiles(map);
        setActive(map["SKILL.md"] !== undefined ? "SKILL.md" : loaded[0]?.[0] ?? "SKILL.md");
      } catch (loadError) {
        if (!cancelled) setError(errorText(loadError));
      } finally {
        if (!cancelled) setBusy(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [open, skill?.id]);

  useLayoutEffect(() => {
    if (!open) return;
    opener.current = document.activeElement as HTMLElement | null;
    return () => {
      const target = opener.current;
      opener.current = null;
      queueMicrotask(() => target?.focus?.());
    };
  }, [open]);

  useLayoutEffect(() => {
    if (!open) return;
    queueMicrotask(() => {
      if (phase === "create") nameRef.current?.focus();
      else (editorRef.current ?? dialog.current)?.focus();
    });
  }, [open, phase]);

  const activeBytes = useMemo(() => new TextEncoder().encode(files[active] ?? "").length, [files, active]);
  const activeCap = active === "SKILL.md" ? LOCAL_SKILL_LIMITS.skillMd : LOCAL_SKILL_LIMITS.file;

  if (!open) return null;

  const requestClose = () => {
    if (busy) return;
    if (dirty) {
      setDiscard(true);
      return;
    }
    onClose();
  };

  const createSkill = async () => {
    if (!name.trim()) {
      setError("Give the skill a name; it becomes the folder name and the SKILL.md `name:` entry.");
      return;
    }
    const markdown = composeSkillMarkdown(name, description, body || STARTER_BODY);
    const problem = localSkillProblem({ "SKILL.md": markdown });
    if (problem) {
      setError(problem);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const created = await cmd.skillLocalCreate({ "SKILL.md": markdown });
      setSkillId(created.id);
      setExpected(created.updated_at ?? 0);
      setFiles({ "SKILL.md": markdown });
      setActive("SKILL.md");
      setPhase("edit");
      setDirty(false);
      onSaved();
    } catch (createError) {
      setError(errorText(createError));
    } finally {
      setBusy(false);
    }
  };

  const save = async () => {
    const problem = localSkillProblem(files);
    if (problem) {
      setError(problem);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const saved = await cmd.skillLocalSave(skillId, files, expected);
      setExpected(saved.updated_at ?? expected);
      setDirty(false);
      onSaved();
      onClose();
    } catch (saveError) {
      // A stale revision or a refused path is shown as written by Rust.
      setError(errorText(saveError));
    } finally {
      setBusy(false);
    }
  };

  const addFile = () => {
    const path = newPath.trim();
    if (!path) return;
    if (!localSkillFileAllowed(path)) {
      setError("Only .md, .txt, .json, .yaml, .yml and .csv files can be added.");
      return;
    }
    if (Object.keys(files).some((existing) => existing.toLowerCase() === path.toLowerCase())) {
      setError("That file already exists; open it instead.");
      return;
    }
    setFiles({ ...files, [path]: "" });
    setActive(path);
    setNewPath("");
    setDirty(true);
    setError(null);
  };

  const removeFile = (path: string) => {
    if (path === "SKILL.md") return;
    const next = { ...files };
    delete next[path];
    setFiles(next);
    setActive("SKILL.md");
    setDirty(true);
  };

  return (
    <>
      <div class="modal-backdrop" onClick={requestClose}>
        <div
          class="modal skill-editor"
          role="dialog"
          aria-modal="true"
          aria-labelledby="skill-editor-title"
          tabIndex={-1}
          ref={dialog}
          onKeyDown={(event: KeyboardEvent) => {
            if (event.key === "Escape") {
              event.preventDefault();
              event.stopPropagation();
              requestClose();
              return;
            }
            trapTab(event, dialog.current);
          }}
          onClick={(event) => event.stopPropagation()}
        >
          <div class="modal-head">
            <h2 id="skill-editor-title">
              {phase === "create" ? "New local skill" : `Edit ${skill?.name ?? (name || "local skill")}`}
            </h2>
            <IconButton icon="close" label="Close skill editor" onClick={requestClose} />
          </div>

          {phase === "create" ? (
            <div class="skill-editor-create">
              <label class="skill-editor-field">
                <span>Name</span>
                <input
                  ref={nameRef}
                  value={name}
                  placeholder="Release review"
                  onInput={(event: any) => {
                    setName(event.currentTarget.value);
                    setError(null);
                  }}
                />
              </label>
              <label class="skill-editor-field">
                <span>Description (optional)</span>
                <input
                  value={description}
                  placeholder="What this skill helps with"
                  onInput={(event: any) => setDescription(event.currentTarget.value)}
                />
              </label>
              <label class="skill-editor-field">
                <span>Starter SKILL.md</span>
                <textarea
                  rows={10}
                  value={body}
                  placeholder={STARTER_BODY}
                  onInput={(event: any) => setBody(event.currentTarget.value)}
                />
              </label>
              <p class="dim skill-editor-note">
                Local skills live in Neelima's app library. They are plain instructions: nothing runs
                from them, and they never carry credentials.
              </p>
            </div>
          ) : (
            <div class="skill-editor-body">
              <div class="skill-editor-files">
                <span class="skill-editor-files-head">Files</span>
                {Object.keys(files).sort().map((path) => (
                  <div class={`skill-file-row ${path === active ? "active" : ""}`} key={path}>
                    <button class="ghost skill-file-open" onClick={() => setActive(path)} aria-pressed={path === active}>
                      {path}
                    </button>
                    {path === "SKILL.md" ? null : (
                      <button
                        class="ghost danger skill-file-remove"
                        aria-label={`Delete ${path}`}
                        onClick={() => setConfirmDelete(path)}
                      >
                        ×
                      </button>
                    )}
                  </div>
                ))}
                <div class="skill-file-add">
                  <input
                    aria-label="New supporting file path"
                    placeholder="references/notes.md"
                    value={newPath}
                    onInput={(event: any) => setNewPath(event.currentTarget.value)}
                    onKeyDown={(event: KeyboardEvent) => {
                      if (event.key === "Enter") {
                        event.preventDefault();
                        addFile();
                      }
                    }}
                  />
                  <button class="ghost" disabled={busy} onClick={addFile}>Add file</button>
                </div>
                <p class="dim skill-editor-limits">
                  Markdown, TXT, JSON, YAML, CSV · {Object.keys(files).length}/{LOCAL_SKILL_LIMITS.files} files
                </p>
              </div>
              <div class="skill-editor-main">
                <div class="skill-editor-active">
                  <b>{active}</b>
                  <span class={activeBytes > activeCap ? "skill-editor-over" : "dim"}>
                    {activeBytes.toLocaleString()} / {activeCap.toLocaleString()} bytes
                  </span>
                </div>
                <textarea
                  ref={editorRef}
                  class="skill-editor-text"
                  aria-label={`Edit ${active}`}
                  value={files[active] ?? ""}
                  spellcheck={false}
                  onInput={(event: any) => {
                    setFiles({ ...files, [active]: event.currentTarget.value });
                    setDirty(true);
                    setError(null);
                  }}
                />
                {active === "SKILL.md" ? (
                  <p class="dim skill-editor-note">
                    Frontmatter needs a non-empty <code>name:</code>. Detected name:{" "}
                    <b>{skillMarkdownName(files["SKILL.md"] ?? "") || "missing"}</b>
                  </p>
                ) : null}
              </div>
            </div>
          )}

          {error ? <p class="skill-editor-error" role="alert">{error}</p> : null}

          <div class="skill-editor-actions">
            <span class="dim skill-editor-status">
              {phase === "edit" ? (dirty ? "Unsaved changes" : "Saved") : "Nothing is written until you create the skill."}
            </span>
            <Button variant="secondary" onClick={requestClose} disabled={busy}>Close</Button>
            {phase === "create" ? (
              <Button variant="primary" onClick={() => void createSkill()} disabled={busy}>
                {busy ? "Creating…" : "Create skill"}
              </Button>
            ) : (
              <Button variant="primary" onClick={() => void save()} disabled={busy}>
                {busy ? "Saving…" : "Save skill"}
              </Button>
            )}
          </div>
        </div>
      </div>

      <ConfirmDialog
        open={discard}
        title="Discard local skill changes?"
        message="Unsaved edits to this skill will be lost. The saved version on disk is unchanged."
        confirmLabel="Discard"
        danger
        onConfirm={() => {
          setDiscard(false);
          onClose();
          return true;
        }}
        onCancel={() => setDiscard(false)}
      />
      <ConfirmDialog
        open={confirmDelete !== null}
        title={`Delete ${confirmDelete ?? "file"}?`}
        message="This removes the file from the skill when you save. SKILL.md cannot be deleted."
        confirmLabel="Delete file"
        danger
        onConfirm={() => {
          if (confirmDelete) removeFile(confirmDelete);
          return true;
        }}
        onCancel={() => setConfirmDelete(null)}
      />
    </>
  );
}

export default SkillEditorDialog;
