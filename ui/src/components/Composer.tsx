import { useCallback, useEffect, useMemo, useRef, useState } from "preact/hooks";
import { t, BUNDLED_LOCALES, installedTags } from "../i18n";
import { getState, refreshTasks, resetTask, setState, toast, useStore } from "../store";
import { startVerification } from "../aiq/store";
import { modelSlug, withModeThinking } from "../modelRef";
import { cmd } from "../tauri";
import { Icon, type IconName } from "./Icon";
import { ChatModelPicker, type EffortLevel, type PickerOption } from "./aiq/ChatModelPicker";
import { ConfirmDialog } from "./ui";
import { contextPreviewRequestKey, formatBytes, type ContextPreview } from "../contextPreview";
import { ContextPicker } from "./ContextPicker";
import { extractAttachmentText, validateAttachment, type AttachmentFile } from "../attachments";
import { isAgentRunning } from "../agentState";
import type { DocRec } from "../editorTabs";
import type { TranscriptEntry } from "../types";
import { rememberUserImages } from "../userImageEcho";
import { docDir, docDirty, docName } from "../editorTabs";
import { workspaceName } from "../shell";
import { addWorkspace } from "./Sidebar";
import type { Skill } from "../skills";
import {
  MAX_TASK_SKILLS, filterSkills, mergeSkillSelection, removeSlashToken, skillKey, slashTokenAt,
} from "../composerSkills";
import {
  MAX_EDITOR_CONTEXT_ITEMS, addEditorContext, buildEditorContext, contextsForWorkspace,
  editorContextDetail, formatEditorContext, removeEditorContext,
} from "../editorContext";
import { setActiveChatLiveCoding, startLiveCoding, stopLiveCoding, getLiveSession } from "../liveCodingSession";

type LocalAttachment = { id: string; file: File; status: string; promptText: string; preview?: string };
type SlashState = { start: number; end: number; query: string };

/** Session-local counter for optimistic echo ids. Echo entries are negative
 *  (real transcript ids are strictly positive), so they can never collide
 *  with a persisted entry or trip the id+ts dedupe in App.handleEvent. */
let optimisticEchoSeq = 0;

const MODE_LABEL: Record<string, string> = {
  ask_all: "Ask every time",
  ask_writes: "Auto-approve reads",
  full_access: "Full access",
};

const PROMPTS: Record<string, string> = {
  "Project review": "Review this project thoroughly, inspect relevant files, and give me a concise evidence-based summary with next steps.",
  "Image brief": "Help me create an image brief for this project. First clarify the intended use and visual direction, then prepare a detailed image prompt.",
  "Search project": "Search this project for ",
  "Music brief": "Help me draft a creative music brief for this project, including mood, genre, tempo, and instrumentation.",
};

// The welcome cards that used to sit on the homepage were removed for a calmer
// first screen; their prompts live here so nothing became unreachable. Every
// entry writes real text into the composer — no placeholder actions.
const STARTER_GROUPS: { head: string; items: { label: string; text: string; icon: IconName }[] }[] = [
  {
    head: "Start here",
    items: [
      { label: "Review this project", icon: "layers", text: "Review this workspace, summarize the project, and suggest a short prioritized task list." },
      { label: "Explain this codebase", icon: "code", text: "Explain the main files and architecture in this workspace in clear, beginner-friendly language." },
      { label: "Plan next steps", icon: "arrow-up-right", text: "Inspect this workspace and identify the three most useful next engineering tasks, with reasons." },
    ],
  },
  {
    head: "Briefs and search",
    items: [
      { label: "Project review brief", icon: "layers", text: PROMPTS["Project review"] },
      { label: "Image brief", icon: "spark", text: PROMPTS["Image brief"] },
      { label: "Search project", icon: "search", text: PROMPTS["Search project"] },
      { label: "Music brief", icon: "spark", text: PROMPTS["Music brief"] },
    ],
  },
];

/** Rows the capsule grows to before it scrolls internally. */
const MAX_FIELD_ROWS = 8;

export function Composer() {
  const s = useStore();
  const ref = useRef<HTMLTextAreaElement>(null);
  const [menu, setMenu] = useState<null | "mode" | "editor" | "project" | "ideas" | "replyLang">(null);
  // Localization Phase 4: an explicit per-message reply-language request.
  // Empty string means the saved preferences apply; a tag here overrides
  // every mode for THIS message only and is never persisted.
  const [replyLangOverride, setReplyLangOverride] = useState<string>("");
  const [skills, setSkills] = useState<Skill[]>([]);
  const [skillsError, setSkillsError] = useState<string | null>(null);
  // Persistent selection (Skills popover). Survives sends and workspace reloads.
  const [selectedSkills, setSelectedSkills] = useState<string[]>([]);
  // Prompt-only selection (3S-3 "/" picker); cleared after an accepted send.
  const [promptSkills, setPromptSkills] = useState<string[]>([]);
  const [slash, setSlash] = useState<(SlashState & { index: number }) | null>(null);
  const [skillBudget, setSkillBudget] = useState(8192);
  // Step 3: project context. `contextToggle` is null until the user decides,
  // so the saved settings value is the default without overriding a choice.
  const [contextToggle, setContextToggle] = useState<boolean | null>(null);
  const [contextExclude, setContextExclude] = useState<string[]>([]);
  const [contextPreview, setContextPreview] = useState<ContextPreview | null>(null);
  const [contextPreviewKey, setContextPreviewKey] = useState("");
  const [contextScanning, setContextScanning] = useState(false);
  const [attachments, setAttachments] = useState<LocalAttachment[]>([]);
  const attachmentsRef = useRef<LocalAttachment[]>([]);
  attachmentsRef.current = attachments;
  const fileInput = useRef<HTMLInputElement>(null);
  // Re-entrancy lock for send(): set synchronously before the first await and
  // cleared in `finally`. The `taskStartPending` store flag alone cannot guard
  // the dialog/preview window between Enter and the invoke (it is set only
  // right before the command), so a second Enter used to double-fire the task
  // command and create two conversations from one message.
  const sendLock = useRef(false);
  useEffect(() => () => {
    for (const item of attachmentsRef.current) {
      if (item.preview) { try { URL.revokeObjectURL(item.preview); } catch { /* ignore */ } }
    }
  }, []);
  const taskBusy = s.taskStartPending || isAgentRunning(s.agentState);
  const continuationTaskId = s.openTask?.id ?? (!taskBusy ? s.taskId : null);
  const continuationLabel = s.openTask?.title ?? (continuationTaskId ? "this conversation" : null);
  const readOnly = false;
  // CP9: only the current workspace's explicit editor context is visible and
  // sendable. This filter is the last line of defence if a workspace switch
  // races the store's cleanup effect.
  const editorContexts = contextsForWorkspace(s.editorContexts ?? [], s.activeWorkspacePath);
  // Automatic project context must not re-read those exact paths from disk:
  // the user explicitly chose the live draft/range, and a stale disk copy
  // would be a second, contradictory version of the same file.
  const editorExclude = Array.from(new Set(editorContexts.map((item) => item.path)));
  const hasText = !!s.composerText.trim() || editorContexts.length > 0 ||
    attachments.some((attachment) => attachment.status.startsWith("Ready"));
  const projectName = workspaceName(s.activeWorkspacePath);
  // The outgoing selection is the ordered union of both, so the label and cap
  // always describe what would actually be sent.
  const selection = mergeSkillSelection(selectedSkills, promptSkills);
  // One count for the outgoing union: a chip for a skill that is also checked
  // must not read as two selections.
  const skillsLabel = selection.length ? `Skills · ${selection.length}` : "Skills · none";
  const skillName = (key: string) => skills.find((skill) => skillKey(skill) === key)?.name ?? key;

  // Dialog-backed replacement for window.confirm: suspends the caller until
  // the user answers, then resumes with true (confirm) or false (cancel).
  const [confirm, setConfirm] = useState<{ resolve: (v: boolean) => void; title: string; message: string } | null>(null);
  const ask = (title: string, message: string): Promise<boolean> =>
    new Promise((resolve) => setConfirm({ resolve, title, message }));

  // Auto-grow: one row at rest, up to MAX_FIELD_ROWS rows, then internal scroll.
  // Row height comes from the resolved style so the cap survives a theme or
  // zoom change; a zero-height box (jsdom) is left alone.
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    const style = window.getComputedStyle(el);
    const lineHeight = parseFloat(style.lineHeight) || 20;
    const verticalPadding = (parseFloat(style.paddingTop) || 0) + (parseFloat(style.paddingBottom) || 0);
    const max = Math.round(lineHeight * MAX_FIELD_ROWS + verticalPadding);
    const content = el.scrollHeight - verticalPadding;
    if (!Number.isFinite(content) || content <= 0) { el.style.height = ""; el.style.overflowY = ""; return; }
    const next = Math.min(Math.round(content + verticalPadding), max);
    el.style.height = `${next}px`;
    el.style.overflowY = content > max ? "auto" : "hidden";
  }, [s.composerText]);

  const addAttachments = async (files: FileList | File[] | null) => {
    if (!files?.length) return;
    const chosen = Array.from(files);
    const existingBytes = attachments.reduce((total, item) => total + item.file.size, 0);
    let reservedBytes = existingBytes;
    const next: LocalAttachment[] = [];
    for (const file of chosen) {
      const validation = validateAttachment(file, reservedBytes);
      if (!validation.kind) { toast("warn", `${file.name}: ${validation.error}`); continue; }
      const isImage = validation.kind === "image";
      reservedBytes += file.size;
      let preview: string | undefined;
      if (isImage) {
        try { preview = URL.createObjectURL(file); } catch { preview = undefined; }
      }
      const item: LocalAttachment = { id: `${Date.now()}-${next.length}-${file.name}`, file, status: isImage ? "Checking local image…" : "Extracting locally…", promptText: "", preview };
      next.push(item);
      setAttachments((current) => [...current, item]);
      if (isImage) {
        setAttachments((current) => current.map((attachment) => attachment.id === item.id
          ? { ...attachment, status: "Ready · local image only; no OCR/vision", promptText: `[Image attachment: ${file.name} (${file.type}, ${file.size} bytes). Image is preserved locally but its pixels are not included in this text prompt.]` }
          : attachment));
      } else {
        try {
          const extracted = await extractAttachmentText(file as AttachmentFile);
          const text = extracted.trim();
          const status = text ? "Ready · text extracted locally" : "Ready · no embedded text found (scanned/OCR PDF not supported)";
          setAttachments((current) => current.map((attachment) => attachment.id === item.id
            ? { ...attachment, status, promptText: text ? `[Local attachment: ${file.name}]\n${text}\n[/Local attachment]` : `[Attachment: ${file.name}; no text could be extracted locally. OCR is not available.]` }
            : attachment));
        } catch (error) {
          const status = `Extraction failed: ${String(error).slice(0, 240)}`;
          setAttachments((current) => current.map((attachment) => attachment.id === item.id ? { ...attachment, status, promptText: `[Attachment ${file.name} could not be extracted locally: ${status}]` } : attachment));
        }
      }
    }
  };
  const removeAttachment = (id: string) => setAttachments((current) => {
    const target = current.find((attachment) => attachment.id === id);
    if (target?.preview) { try { URL.revokeObjectURL(target.preview); } catch { /* ignore */ } }
    return current.filter((attachment) => attachment.id !== id);
  });

  // 3S-3: the library is no longer read once on mount. A workspace switch can
  // change the visible workspace skills, and Settings/Marketplace writes bump
  // `skillsRevision`. A failed read is surfaced as a retryable error instead of
  // masquerading as an empty library.
  const reloadSkills = useCallback(async () => {
    try {
      const next = await cmd.skillsList();
      setSkills(Array.isArray(next) ? next : []);
      setSkillsError(null);
    } catch (error) {
      setSkillsError(String(error));
    }
  }, []);
  useEffect(() => {
    void reloadSkills();
  }, [reloadSkills, s.activeWorkspacePath, s.skillsRevision]);

  // A refreshed list can no longer offer workspace skills from the folder that
  // was just closed. Drop only those stale workspace checkboxes; app-level and
  // still-valid workspace choices are kept, and prompt chips are untouched.
  useEffect(() => {
    const available = new Set(skills.map(skillKey));
    setSelectedSkills((current) => {
      const next = current.filter((key) => !key.startsWith("workspace:") || available.has(key));
      return next.length === current.length ? current : next;
    });
  }, [skills]);

  // A different prompt belongs to a different workspace: prompt-only chips are
  // cleared on a workspace change. Persistent checkboxes are pruned above.
  useEffect(() => {
    setPromptSkills([]);
    setSlash(null);
  }, [s.activeWorkspacePath]);

  const slashOptions = useMemo(
    () => (slash ? filterSkills(skills, slash.query) : []),
    [slash?.query, skills],
  );
  const slashOpen = !!slash;
  useEffect(() => {
    if (!slashOpen) return;
    const onPointerDown = (event: Event) => {
      if ((event.target as Element | null)?.closest?.(".slash-skill-picker")) return;
      setSlash(null);
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [slashOpen]);

  const contextEnabled = contextToggle ?? s.settings?.context?.enabled ?? false;
  const readyAttachments = attachments.filter((attachment) => attachment.status.startsWith("Ready"));
  const projectContextPrompt = [
    s.composerText.trim(),
    formatEditorContext(editorContexts),
    ...readyAttachments.map((attachment) => attachment.promptText),
  ].filter(Boolean).join("\n\n");
  const previewRequestKey = contextPreviewRequestKey({
    prompt: projectContextPrompt,
    provider: s.providerSelected,
    workspace: s.activeWorkspacePath ?? "",
    exclude: contextExclude,
    excludeEditor: editorExclude,
    taskId: continuationTaskId,
    enabled: contextEnabled,
  });
  // One Rust-owned snapshot drives both the visible file preview and the
  // native confirmation. Its key changes whenever outgoing text, provider,
  // workspace, task or exclusions change.
  useEffect(() => {
    if (!projectContextPrompt || !s.activeWorkspacePath || !contextEnabled) {
      setContextPreview(null);
      setContextPreviewKey("");
      setContextScanning(false);
      return;
    }
    let cancelled = false;
    setContextPreview(null);
    setContextPreviewKey("");
    setContextScanning(true);
    const timer = setTimeout(() => {
      cmd.contextPreview(projectContextPrompt, s.providerSelected, contextExclude, continuationTaskId, contextEnabled, editorExclude)
        .then((preview) => {
          if (!cancelled) {
            setContextPreview(preview);
            setContextPreviewKey(previewRequestKey);
            setContextScanning(false);
          }
        })
        .catch(() => { if (!cancelled) { setContextPreview(null); setContextPreviewKey(""); setContextScanning(false); } });
    }, 450);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [projectContextPrompt, s.activeWorkspacePath, s.providerSelected, contextEnabled, contextExclude.join("|"), editorExclude.join("|"), continuationTaskId]);

  const addEditorDoc = (doc: DocRec) => {
    const current = getState();
    if (!current.activeWorkspacePath) {
      toast("warn", t("composer.chooseFolderBeforeContext"));
      return;
    }
    const built = buildEditorContext({
      workspace: current.activeWorkspacePath,
      path: doc.path,
      draft: doc.draft,
      original: doc.original,
    });
    if ("error" in built) { toast("warn", built.error); return; }
    const result = addEditorContext(current.editorContexts ?? [], built.item);
    if (result.error) { toast("warn", result.error); return; }
    setState({ editorContexts: result.items });
    setMenu(null);
    toast("info", `${result.replaced ? "Updated" : "Added"} ${doc.path} to this prompt's editor context. Review or remove it before sending.`);
  };
  const removeEditorAttachment = (key: string) => {
    setState((current) => ({ editorContexts: removeEditorContext(current.editorContexts ?? [], key) }));
  };

  const pickProject = async (id: string) => {
    setMenu(null);
    const workspace = s.workspaces.find((entry) => entry.id === id);
    if (!workspace || workspace.id === s.activeWorkspace) return;
    try {
      await cmd.workspaceUse(workspace.id);
      // Same state transition the rail's project list performs; App clears the
      // editor context and task view when the workspace actually changes.
      setState({ activeWorkspace: workspace.id, activeWorkspacePath: workspace.path, view: "chat" });
      toast("info", `Workspace: ${workspace.name}`);
    } catch (e) { toast("error", String(e)); }
  };

  const useStarter = (text: string) => {
    setState({ composerText: text });
    setMenu(null);
    ref.current?.focus();
  };

  // Composer menus (3Q-4A): Escape closes and returns focus to the trigger,
  // ArrowUp/ArrowDown/Home/End move through the items, and a pointer press
  // anywhere outside the anchors dismisses. Before this the only way to close a
  // menu was to click its trigger again, which left keyboard users stuck.
  useEffect(() => {
    if (!menu) return;
    const onPointerDown = (event: Event) => {
      const target = event.target as Element | null;
      if (target?.closest?.(".composer-menu-anchor")) return;
      setMenu(null);
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [menu]);

  const closeMenuAndRefocus = () => {
    const trigger = document.querySelector<HTMLElement>(".composer-menu-anchor button[aria-expanded='true']");
    const target = trigger?.closest(".composer-menu-anchor")?.querySelector<HTMLElement>("button") ?? trigger;
    setMenu(null);
    queueMicrotask(() => target?.focus());
  };

  const onMenuKeyDown = (event: KeyboardEvent) => {
    if (!menu) return;
    const root = event.currentTarget as HTMLElement | null;
    const open = root?.querySelector<HTMLElement>('.composer-menu-anchor [role="menu"]');
    if (!open) return;
    if (event.key === "Escape") {
      event.preventDefault();
      // Stop here so an enclosing surface does not also react to Escape.
      event.stopPropagation();
      const trigger = open.closest(".composer-menu-anchor")?.querySelector<HTMLElement>("button");
      setMenu(null);
      queueMicrotask(() => trigger?.focus());
      return;
    }
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp" && event.key !== "Home" && event.key !== "End") return;
    const items = Array.from(open.querySelectorAll<HTMLElement>('[role="menuitem"]:not([disabled])'));
    if (items.length === 0) return;
    event.preventDefault();
    const index = items.indexOf(document.activeElement as HTMLElement);
    let next;
    if (event.key === "Home") next = 0;
    else if (event.key === "End") next = items.length - 1;
    else if (event.key === "ArrowDown") next = index < 0 ? 0 : (index + 1) % items.length;
    else next = index < 0 ? items.length - 1 : (index - 1 + items.length) % items.length;
    items[next].focus();
  };

  // Pick a skill for THIS message. The token is removed from the draft so the
  // skill name never becomes prompt text, and the chip does not touch the
  // persistent checkbox selection.
  const addPromptSkill = (skill: Skill) => {
    const key = skillKey(skill);
    const union = mergeSkillSelection(selectedSkills, promptSkills);
    if (!union.includes(key) && union.length >= MAX_TASK_SKILLS) {
      toast("warn", `Select at most ${MAX_TASK_SKILLS} skills per task. Remove one first.`);
      return;
    }
    if (!promptSkills.includes(key)) setPromptSkills((current) => [...current, key]);
    const token = slash;
    if (token) {
      const removed = removeSlashToken(getState().composerText, token);
      setState({ composerText: removed.text });
      // Restore focus and put the caret where the token was.
      setTimeout(() => {
        const el = ref.current;
        if (!el) return;
        el.focus();
        el.setSelectionRange(removed.caret, removed.caret);
      }, 0);
    }
    setSlash(null);
  };

  const onComposerInput = (event: any) => {
    const value = String(event.currentTarget.value ?? "");
    const caret = typeof event.currentTarget.selectionStart === "number"
      ? event.currentTarget.selectionStart
      : value.length;
    setState({ composerText: value });
    const token = slashTokenAt(value, caret);
    if (token) {
      if (!slash) void reloadSkills();
      setSlash({ ...token, index: 0 });
    } else if (slash) {
      setSlash(null);
    }
  };

  // v1.2.0 attachment persistence: images reuse the echo data URLs (already
  // in memory); documents are read once more. The backend store is
  // digest-addressed, so re-sends deduplicate automatically.
  const persistAttachments = async (taskId: string, list: LocalAttachment[], imageDataUrls: (string | "")[]) => {
    let imageIndex = 0;
    for (const attachment of list) {
      try {
        const isImage = attachment.file.type.startsWith("image/");
        let bytesBase64: string;
        const echoUrl = isImage ? imageDataUrls[imageIndex] : undefined;
        if (isImage) imageIndex += 1;
        if (echoUrl) {
          bytesBase64 = echoUrl.slice(echoUrl.indexOf(",") + 1);
        } else {
          const bytes = new Uint8Array(await attachment.file.arrayBuffer());
          let binary = "";
          for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
          bytesBase64 = btoa(binary);
        }
        await cmd.attachmentStore({
          taskId,
          name: attachment.file.name,
          mime: attachment.file.type || "application/octet-stream",
          bytesBase64,
        });
      } catch (error) {
        toast("warn", `${attachment.file.name} could not be archived: ${String(error)}`);
      }
    }
  };

  const onComposerKeyDown = (event: KeyboardEvent) => {
    // IME composition (CJK input): Enter confirms the in-flight conversion.
    // Submitting here would send half-composed text and clear the composer
    // (keyCode 229 is the legacy composing marker some browsers still send).
    if (event.isComposing || event.keyCode === 229) return;
    if (slash) {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        setSlash(null);
        return;
      }
      if (slashOptions.length && (event.key === "ArrowDown" || event.key === "ArrowUp")) {
        event.preventDefault();
        const step = event.key === "ArrowDown" ? 1 : -1;
        const index = (slash.index + step + slashOptions.length) % slashOptions.length;
        setSlash({ ...slash, index });
        return;
      }
      if (slashOptions.length && (event.key === "Enter" || event.key === "Tab")) {
        event.preventDefault();
        addPromptSkill(slashOptions[Math.min(slash.index, slashOptions.length - 1)]);
        return;
      }
      if (event.key === "Enter" && !event.shiftKey) {
        event.preventDefault();
        setSlash(null);
        void send();
        return;
      }
    }
    if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); void send(); }
  };

  const send = async () => {
    const current = getState();
    const currentText = current.composerText.trim();
    const selectedAttachments = attachments.filter((attachment) => attachment.status.startsWith("Ready"));
    const selectedEditorContexts = contextsForWorkspace(current.editorContexts ?? [], current.activeWorkspacePath);
    const text = currentText;
    if (!text && selectedAttachments.length === 0 && selectedEditorContexts.length === 0) return;
    // AIQ-6: "/verify <subject>" runs the verification engine in THIS
    // conversation instead of starting an agent task. Feature-detected: a
    // build without the backend falls through and sends the text normally.
    if (text.startsWith("/verify ")) {
      const subject = text.slice("/verify ".length).trim();
      if (subject) {
        const conversationId = current.taskId ?? current.openTask?.id;
        if (!conversationId) {
          toast("warn", "Open or start a conversation first — verification reports land in the current chat.");
          return;
        }
        const runId = await startVerification(subject, conversationId);
        if (runId) {
          setState({ composerText: "" });
        } else {
          toast("warn", "The verification engine is not connected in this build.");
        }
        return;
      }
    }
    // Live-coding routing (v2.6.0): with the chat's Live-coding chip on, the
    // chatbox prompts stream code from the API provider into THIS chat via the
    // session engine — no agent task starts, so no approvals/conversation
    // transcript are involved. The engine refuses a second concurrent stream.
    if (current.liveCodingActive) {
      if (isAgentRunning(current.agentState) || current.taskStartPending) {
        toast("warn", t("composer.liveCodingBlocked"));
        return;
      }
      if (!current.activeWorkspacePath) {
        toast("warn", t("composer.chooseFolderLiveCoding"));
        return;
      }
      if (selectedAttachments.length || selectedEditorContexts.length || mergeSkillSelection(selectedSkills, promptSkills).length) {
        toast("info", t("composer.liveCodingHint"));
        return;
      }
      const started = await startLiveCoding(text);
      if (started) setState({ composerText: "" });
      return;
    }
    // Capture the exact outgoing selection once: the label, prompt and both
    // task commands must agree, and a later state change cannot alter it.
    const outgoingSkills = mergeSkillSelection(selectedSkills, promptSkills);
    if (outgoingSkills.length > MAX_TASK_SKILLS) {
      toast("error", `Select at most ${MAX_TASK_SKILLS} skills per task. Remove ${outgoingSkills.length - MAX_TASK_SKILLS} first.`);
      return;
    }
    const editorBlock = formatEditorContext(selectedEditorContexts);
    const message = [text, editorBlock, ...selectedAttachments.map((attachment) => attachment.promptText)].filter(Boolean).join("\n\n");
    // Capture before resetTask(): a failed start must restore the same
    // explicit attachments, not silently drop them with the prompt text.
    const retainedEditorContexts = current.editorContexts ?? [];
    if (current.taskStartPending) return;
    if (isAgentRunning(current.agentState)) {
      toast("warn", t("composer.taskRunning"));
      return;
    }
    if (!current.activeWorkspacePath) {
      toast("warn", t("composer.chooseFolderBeforeTask"));
      return;
    }
    const external = providerIsExternal(current.providerSelected);
    // Re-entrancy guard: everything below can await (dialogs, context scan,
    // OS consent). A second Enter must never reach the task commands.
    if (sendLock.current) return;
    sendLock.current = true;
    try {
    if (outgoingSkills.length && external &&
        !(await ask("Send with skills?", "Selected SKILL.md contents will be included in the first task message sent to the selected AI provider. Continue?"))) return;
    if (selectedAttachments.length && external &&
        !(await ask("Send attachments?", "Extracted document text and image filenames/status notes will be sent to the selected AI provider as part of your prompt. Original files stay local; image pixels are not uploaded. Continue?"))) return;
    if (selectedEditorContexts.length && external &&
        !(await ask("Send editor context?", "The shared editor context (including any unsaved changes) will be sent to the selected AI provider as part of your prompt. Original files stay local. Continue?"))) return;
    // Re-read the store after the dialogs: Home/another task may have been
    // opened while a dialog was up, and the decision of which conversation
    // this message belongs to must match what the user sees NOW, not the
    // pre-dialog snapshot.
    const fresh = getState();
    if (fresh.taskStartPending || isAgentRunning(fresh.agentState)) return;
    if (!fresh.activeWorkspacePath) {
      toast("warn", t("composer.chooseFolderBeforeTask"));
      return;
    }
    const freshBusy = fresh.taskStartPending || isAgentRunning(fresh.agentState);
    const sourceTaskId = fresh.openTask?.id ?? (!freshBusy ? fresh.taskId : null);
    const exclude = Array.from(new Set(contextExclude));
    const excludeEditor = Array.from(new Set(selectedEditorContexts.map((item) => item.path)));
    // SEC-002 Phase C: project context leaving the machine is authorized by a
    // NATIVE OS dialog that the backend opens. The renderer cannot approve it:
    // there is no argument here that claims consent, and the token only exists
    // if the user answered that dialog. A "Don't send" answer (or a dialog that
    // cannot be shown) cancels this send, so nothing is transmitted.
    let consentToken: string | null = null;
    if (contextEnabled && external) {
      try {
        const requestKey = contextPreviewRequestKey({
          prompt: message,
          provider: fresh.providerSelected,
          workspace: fresh.activeWorkspacePath,
          exclude,
          excludeEditor,
          taskId: sourceTaskId,
          enabled: true,
        });
        let reviewed = contextPreview;
        if (!reviewed || contextPreviewKey !== requestKey) {
          setContextScanning(true);
          reviewed = await cmd.contextPreview(message, fresh.providerSelected, exclude, sourceTaskId, true, excludeEditor);
          setContextPreview(reviewed);
          setContextPreviewKey(requestKey);
          setContextScanning(false);
        }
        if (reviewed.files.length > 0) {
          if (!reviewed.preview_id) throw new Error("The backend did not retain this project-context preview. Review the files again.");
          const confirmation = await cmd.contextConfirm(reviewed.preview_id);
          consentToken = confirmation.consent_token ?? null;
        }
      } catch (error) {
        setContextScanning(false);
        toast("error", `Project context was not confirmed: ${String(error)}`);
        return;
      }
    }
    if (!sourceTaskId) resetTask();
    // Reflect what was actually submitted, not the checkbox state afterwards.
    setState({ activeTaskSkills: outgoingSkills.map(skillName) });
    // Preserve the prompt while the backend starts. A failed start must not eat user input.
    const requestId = Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) => byte.toString(16).padStart(2, "0")).join("");
    const context = {
      enabled: contextEnabled,
      exclude,
      exclude_editor: excludeEditor,
      consent_token: consentToken,
    };
    setState({ composerText: message, taskStartPending: true, taskStartRequestId: requestId });
    try {
      const taskId = sourceTaskId
        ? await cmd.taskContinue(sourceTaskId, fresh.providerSelected, message, requestId, context, outgoingSkills, skillBudget, replyLangOverride || null)
        : await cmd.taskStart(message, fresh.providerSelected, requestId, outgoingSkills, skillBudget, context, replyLangOverride || null);
      // Optimistic echo: the user's message appears in the conversation the
      // moment the start command resolves — never gated on the baseline
      // snapshot or the AI response. The reconciler in App.handleEvent swaps
      // this pending copy for the persisted entry when it streams in.
      const echo: TranscriptEntry = {
        id: -(++optimisticEchoSeq),
        ts: Date.now(),
        kind: "user_prompt",
        text: message,
        calls: [],
        pending: true,
      };
      setState((s2) => ({
        taskId,
        openTask: null,
        taskStartPending: false,
        taskStartRequestId: null,
        view: "chat",
        composerText: "",
        editorContexts: [],
        entries: [...s2.entries, echo],
        // The invoke can resolve before the first agent-state event arrives.
        // Keep the composer locked for the accepted task during that gap.
        agentState: s2.agentState === "idle" ? "waiting_for_ai" : s2.agentState,
        taskStartedAt: s2.taskStartedAt ?? Date.now(),
      }));
      // The backend creates the task record synchronously inside the start
      // command, so the sidebar refresh reads real data right away.
      void refreshTasks();
      // The next task starts with a clean veto list; the toggle keeps the user's
      // preference. The transcript entry is the authoritative included list.
      setContextExclude([]);
      setContextPreview(null);
      setContextPreviewKey("");
      const pastedImages = await Promise.all(selectedAttachments
        .filter((attachment) => attachment.file.type.startsWith("image/"))
        .map(async (attachment) => {
          try {
            const bytes = new Uint8Array(await attachment.file.arrayBuffer());
            let binary = "";
            for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
            return `data:${attachment.file.type};base64,${btoa(binary)}`;
          } catch { return ""; }
        }));
      rememberUserImages(message, pastedImages.filter(Boolean));
      // v1.2.0 attachment persistence: the original bytes are stored under the
      // accepted task id so they survive the session and travel inside future
      // exports. Failures are reported but never block the send — the prompt
      // text already carries the extracted content.
      if (taskId && selectedAttachments.length) {
        void persistAttachments(taskId, selectedAttachments, pastedImages);
      }
      for (const attachment of attachmentsRef.current) {
        if (attachment.preview) { try { URL.revokeObjectURL(attachment.preview); } catch { /* ignore */ } }
      }
      setAttachments([]);
      // Prompt-only chips are consumed by the accepted send; checkboxes stay.
      setPromptSkills([]);
      setSlash(null);
    } catch (e) {
      // Restore the USER'S text and attachments. The formatted block is
      // regenerated from the retained items on the next send, so the textarea
      // never fills with a copy of the context payload.
      setState({
        taskId: sourceTaskId ?? fresh.taskId,
        taskStartPending: false,
        taskStartRequestId: null,
        composerText: currentText,
        editorContexts: retainedEditorContexts,
        activeTaskSkills: [],
      });
      toast("error", String(e));
    }
    } finally {
      sendLock.current = false;
    }
  };

  return (
    <>
    <footer class="composer" onKeyDown={onMenuKeyDown}>
      {/* Mandatory AI accuracy disclaimer (Conversational Interface 2.0, P5):
          rendered once, at the bottom of the chat interface directly above
          the composer. It is presentation, not a transcript entry: it is never
          stored in history, never streamed, and never takes focus. */}
      <p class="ai-disclaimer">AI can make mistakes. Treat responses as reference material, not verified facts. Verify important information independently.</p>
      <div class="composer-box">
        <div class="capsule-head">
          <div class="composer-menu-anchor">
            <button
              class="capsule-project"
              title={s.activeWorkspacePath ?? "Choose a project folder"}
              aria-haspopup="menu"
              aria-expanded={menu === "project"}
              onClick={() => setMenu(menu === "project" ? null : "project")}
            >
              <Icon name="folder" size={13} />
              <span class="capsule-project-name">{projectName ?? "Choose project"}</span>
              <Icon name="chevron" class="select-chevron" size={12} />
            </button>
            {menu === "project" ? (
              <div class="menu capsule-menu capsule-menu-down" role="menu" aria-label={t("composer.project")}>
                <div class="menu-head">{t("composer.project")}</div>
                {s.workspaces.length === 0 ? <div class="menu-note">{t("composer.noProjectFolder")}</div> : null}
                {s.workspaces.map((w) => (
                  <button
                    key={w.id}
                    role="menuitem"
                    class={`capsule-menu-item${w.id === s.activeWorkspace ? " menu-checked" : ""}`}
                    title={w.path}
                    onClick={() => void pickProject(w.id)}
                  >
                    <Icon name="folder" size={14} />
                    <span class="menu-item-name">{w.name}</span>
                    {w.id === s.activeWorkspace ? <Icon name="check" size={14} /> : null}
                  </button>
                ))}
                <button role="menuitem" class="capsule-menu-item menu-cta capsule-menu-foot" onClick={() => { setMenu(null); void addWorkspace(); }}>
                  <Icon name="add" size={14} /> <span class="menu-item-name">{t("composer.addProjectFolder")}</span>
                </button>
              </div>
            ) : null}
          </div>
          <span class="capsule-status" title={s.activeWorkspacePath ?? undefined}>
            {s.activeWorkspacePath ? "Private workspace · ready" : "Add a project folder to get started"}
          </span>
          <span class="capsule-grow" />
          <details class="task-skills-picker capsule-details" data-skills-picker>
            <summary title={skillsLabel}>{skillsLabel}</summary>
            <div class="task-skills-panel">
              <p class="dim">Only selected skills are included in this task. Their text is untrusted guidance and cannot change permissions or approvals.</p>
              {skills.filter((skill) => skill.enabled).map((skill) => {
                const key = skillKey(skill);
                return <label key={key}><input type="checkbox" checked={selectedSkills.includes(key)} onChange={(e: any) => { const checked = e.currentTarget.checked; setSelectedSkills((current) => checked ? [...current, key] : current.filter((id) => id !== key)); }} /> {skill.name} <small>{skill.location}</small></label>;
              })}
              {skillsError
                ? <span class="dim">{t("composer.skillsLoadError")}<button class="ghost inline-link" onClick={() => void reloadSkills()}>retry</button></span>
                : !skills.some((skill) => skill.enabled) ? <span class="dim">{t("composer.noSkills")}</span> : null}
              <label class="task-skill-budget">{t("composer.skillBudget")}<input type="number" min="64" max="12000" step="256" value={skillBudget} onInput={(e: any) => setSkillBudget(Math.max(64, Math.min(12000, Number(e.currentTarget.value) || 64)))} /></label>
            </div>
          </details>
          <ContextPicker
            enabled={contextEnabled}
            preview={contextPreview}
            scanning={contextScanning}
            excluded={contextExclude}
            workspaceReady={!!s.activeWorkspacePath}
            budgets={s.settings?.context ?? null}
            onToggle={(next) => setContextToggle(next)}
            onExclude={(path, include) => setContextExclude((current) => include ? current.filter((p) => p !== path) : [...current, path])}
          />
        </div>
        {slash ? (
          <div class="slash-skill-picker" role="listbox" aria-label={t("composer.skillsForMessage")}>
            {slashOptions.map((skill, index) => (
              <button
                key={skillKey(skill)}
                role="option"
                aria-selected={index === slash.index}
                class={index === slash.index ? "slash-skill-active" : undefined}
                data-skill-key={skillKey(skill)}
                onMouseDown={(event: MouseEvent) => event.preventDefault()}
                onClick={() => addPromptSkill(skill)}
              >
                <span class="slash-skill-name">{skill.name}</span>
                <small>{skill.location}{skill.description ? ` · ${skill.description.slice(0, 80)}` : ""}</small>
              </button>
            ))}
            {skillsError
              ? <div class="slash-skill-note">{t("composer.skillsLoadError")}<button class="ghost inline-link" onClick={() => void reloadSkills()}>retry</button></div>
              : slashOptions.length === 0
                ? <div class="slash-skill-note">{skills.some((skill) => skill.enabled) ? "No matching skill." : "No enabled skills. Enable one in Settings first."}</div>
                : null}
            <div class="slash-skill-note">{t("composer.skillsHint")}</div>
          </div>
        ) : null}
        {promptSkills.length ? (
          <div class="prompt-skill-chips" aria-label={t("composer.skillsForMessage")}>
            {promptSkills.map((key) => (
              <span class="prompt-skill-chip" key={key} data-prompt-skill={key}>
                <Icon name="spark" size={11} />
                <span>{skillName(key)}</span>
                <button
                  class="ghost"
                  aria-label={`Remove skill ${skillName(key)} from this message`}
                  onClick={() => setPromptSkills((current) => current.filter((item) => item !== key))}
                >×</button>
              </span>
            ))}
          </div>
        ) : null}
        <div class="capsule-field">
          <textarea
            onPaste={(event: ClipboardEvent) => {
              const items = event.clipboardData?.items;
              if (!items) return;
              const pasted: File[] = [];
              for (const item of Array.from(items)) {
                if (item.kind !== "file" || !item.type.startsWith("image/")) continue;
                const file = item.getAsFile();
                if (!file) continue;
                const ext = (item.type.split("/")[1] || "png").replace("jpeg", "jpg");
                const name = file.name && file.name !== "image.png" ? file.name : `pasted-image-${Date.now()}-${pasted.length + 1}.${ext}`;
                try { pasted.push(new File([file], name, { type: file.type })); } catch { pasted.push(file); }
              }
              if (pasted.length) {
                event.preventDefault();
                void addAttachments(pasted);
              }
            }}
            ref={ref}
            rows={1}
            value={s.composerText}
            placeholder={continuationLabel ? `Continue ${continuationLabel}…` : "Ask Neelima anything…"}
            aria-label={t("composer.messagePlaceholder")}
            disabled={readOnly}
            onInput={onComposerInput}
            onKeyDown={onComposerKeyDown}
          />
        </div>
        {editorContexts.length || attachments.length ? <div class="attachment-list" aria-label={t("composer.attachedContext")}>
          {editorContexts.map((item) => <div class="attachment-item editor-context-item" key={item.key} data-editor-context={item.key}>
            <span class="attachment-file" title={item.path}>{item.path}</span><small>{editorContextDetail(item)}</small>
            <button class="ghost" aria-label={`Remove editor context ${item.path}`} onClick={() => removeEditorAttachment(item.key)}>{t("composer.remove")}</button>
          </div>)}
          {attachments.map((attachment) => <div class={`attachment-item${attachment.preview ? " has-preview" : ""}`} key={attachment.id}>
            {attachment.preview ? <img class="attachment-thumb" src={attachment.preview} alt={`Preview of ${attachment.file.name}`} /> : null}
            <span class="attachment-file" title={attachment.file.name}>{attachment.file.name}</span><small>{attachment.status}</small>
            <button class="attachment-remove" aria-label={`Remove ${attachment.file.name}`} title={`Remove ${attachment.file.name}`} onClick={() => removeAttachment(attachment.id)}><Icon name="close" size={12} /></button>
          </div>)}
        </div> : null}
        <div class="composer-input-row capsule-bar">
          <button class="composer-plus" title={t("composer.attachFiles")} aria-label={t("composer.attachFiles")} onClick={() => fileInput.current?.click()}>
            <Icon name="add" size={18} />
          </button>
          <div class="composer-menu-anchor">
            <button class="composer-plus" title={t("composer.addEditorContext")} aria-label={t("composer.addEditorContext")} aria-haspopup="menu"
              aria-expanded={menu === "editor"} onClick={() => setMenu(menu === "editor" ? null : "editor")}>
              <Icon name="code" size={17} />
            </button>
            {menu === "editor" ? (
              <EditorContextMenu
                docs={s.editorDocs ?? []}
                workspaceReady={!!s.activeWorkspacePath}
                onAdd={addEditorDoc}
              />
            ) : null}
          </div>
          <input ref={fileInput} class="attachment-input" type="file" multiple accept=".pdf,.docx,.txt,.md,.markdown,.csv,.json,.log,image/png,image/jpeg,image/gif,image/webp" aria-label={t("composer.chooseFiles")} onChange={(event: any) => { void addAttachments(event.currentTarget.files); event.currentTarget.value = ""; }} />
          <div class="composer-menu-anchor">
            <button class="capsule-chip" title={t("composer.changePermissionMode")} aria-haspopup="menu" aria-expanded={menu === "mode"} onClick={() => setMenu(menu === "mode" ? null : "mode")}>
              <Icon name="layers" size={12} />
              <span class="capsule-chip-label">{s.settings ? MODE_LABEL[s.settings.permission_mode] : "Ask every time"}</span>
              <Icon name="chevron" class="select-chevron" size={11} />
            </button>
            {menu === "mode" ? <ModeMenu value={s.settings?.permission_mode} onPick={async (mode) => { closeMenuAndRefocus(); await applyMode(mode, ask); }} /> : null}
          </div>
          <div class="composer-menu-anchor">
            <button class="capsule-chip" title={t("composer.replyLanguage")} aria-haspopup="menu" aria-expanded={menu === "replyLang"} onClick={() => setMenu(menu === "replyLang" ? null : "replyLang")}>
              <Icon name="compass" size={12} />
              <span class="capsule-chip-label">{replyLangOverride ? replyLangLabel(replyLangOverride) : t("composer.replyLanguage.auto")}</span>
              <Icon name="chevron" class="select-chevron" size={11} />
            </button>
            {menu === "replyLang" ? (
              <div class="menu capsule-menu" role="menu" aria-label={t("composer.replyLanguage")}>
                <div class="menu-head">{t("composer.replyLanguage")}</div>
                <button type="button" role="menuitem" class={replyLangOverride === "" ? "active" : ""} onClick={() => { setReplyLangOverride(""); closeMenuAndRefocus(); }}>
                  {t("composer.replyLanguage.auto")}
                </button>
                {[...BUNDLED_LOCALES.map((l) => ({ tag: l.tag, name: l.nativeName })), ...installedTags().map((tag) => ({ tag, name: tag }))].map((locale) => (
                  <button type="button" role="menuitem" key={locale.tag} class={replyLangOverride === locale.tag ? "active" : ""} onClick={() => { setReplyLangOverride(locale.tag); closeMenuAndRefocus(); }}>
                    {locale.name} <span class="dim">({locale.tag})</span>
                  </button>
                ))}
              </div>
            ) : null}
          </div>
          <div class="composer-menu-anchor">
            <button class="capsule-chip" title={t("composer.promptStartersTemplates")} aria-haspopup="menu" aria-expanded={menu === "ideas"} onClick={() => setMenu(menu === "ideas" ? null : "ideas")}>
              <Icon name="spark" size={12} />
              <span class="capsule-chip-label">{t("composer.ideas")}</span>
              <Icon name="chevron" class="select-chevron" size={11} />
            </button>
            {menu === "ideas" ? <IdeasMenu onPick={useStarter} onBrowseFiles={() => { setMenu(null); setState({ view: "files" }); }} /> : null}
          </div>
          <div class="composer-menu-anchor">
            {/* Live coding is requested from the chatbox (v2.6.0): toggling it
                scopes the session to THIS chat — sends stream code from the
                API provider and the transcript embeds the session card. It has
                no navigation entry anywhere. */}
            <button
              class={`capsule-chip capsule-chip-live${s.liveCodingActive ? " on" : ""}`}
              title={s.liveCodingActive ? "Live coding on for this chat — sends stream code; click to end the session" : "Live coding — stream code changes from an API model into this chat"}
              aria-pressed={s.liveCodingActive}
              onClick={() => {
                const next = !s.liveCodingActive;
                setActiveChatLiveCoding(next);
                setState({ liveCodingActive: next });
              }}
            >
              <Icon name="terminal" size={12} />
              <span class="capsule-chip-label">{t("composer.liveCoding")}</span>
              {s.liveCodingActive ? <span class="live-chip-dot" aria-hidden="true" /> : null}
            </button>
            {s.liveCodingActive && getLiveSession().state === "streaming" ? (
              <button class="capsule-chip capsule-chip-stop-live" title={t("composer.stopLiveCoding")} onClick={() => stopLiveCoding()}>{t("common.stop")}</button>
            ) : null}
          </div>
          <span class="capsule-grow" />
          {/* AIQ-3E: searchable, provider-grouped picker with provenance
              badges, per-mode memory and the reasoning-effort control where
              a real control exists. Same send-pipeline contract as the
              listbox it replaces: value + onChange(providerSelected). */}
          <ChatModelPicker
            options={codingProviderOptions(s.providers)}
            value={s.providerSelected}
            disabled={taskBusy}
            mode="coding"
            onRefresh={loadProviderMenu}
            onChange={(provider) => { closeMenuAndRefocus(); setState({ providerSelected: provider }); }}
            onSetEffort={(effort) => setComposerEffort(effort)}
            ask={ask}
          />
          {taskBusy ? (
            <button
              class="send-btn capsule-stop"
              title={t("composer.stopRunningTask")}
              aria-label={t("composer.stopTask")}
              onClick={() => { void cmd.taskStop().catch((e) => toast("error", String(e))); }}
            >
              <svg viewBox="0 0 20 20" aria-hidden="true"><rect x="6" y="6" width="8" height="8" rx="1.6" /></svg>
            </button>
          ) : (
            <button class="send-btn" title={t("composer.sendTask")} aria-label={t("composer.sendTask")} onClick={() => void send()} disabled={!hasText || readOnly}>
              <Icon name="send" size={17} />
            </button>
          )}
        </div>
      </div>
    </footer>

    {confirm && (
      <ConfirmDialog
        open
        title={confirm.title}
        message={confirm.message}
        onConfirm={() => {
          confirm.resolve(true);
          return true;
        }}
        onCancel={() => {
          confirm.resolve(false);
          setConfirm(null);
        }}
      />
    )}
    </>
  );
}

async function applyMode(mode: string, ask: (title: string, message: string) => Promise<boolean>) {
  const s = getState();
  if (!s.settings) return;
  if (mode === "full_access" && s.settings.permission_mode !== "full_access" &&
      !(await ask("Enable full access?", "Full access lets the agent run workspace reads, edits, and commands without per-action approval. Destructive commands and built-in safety checks still require approval. Continue?"))) {
    return;
  }
  try {
    const next = await cmd.settingsSet({ ...s.settings, permission_mode: mode as any });
    setState({ settings: next });
  } catch (e) { toast("error", String(e)); }
}

async function loadProviderMenu() {
  try {
    const [providers, settings] = await Promise.all([cmd.providersList(), cmd.settingsGet()]);
    setState({ providers, settings });
  } catch (e) { toast("error", `Could not load providers: ${String(e)}`); }
}

function providerIsExternal(id: string): boolean {
  return id.startsWith("web:") || id.startsWith("api:") || id === "manual";
}

function codingProviderOptions(list: any): PickerOption[] {
  const options: PickerOption[] = [];
  for (const api of Array.isArray(list?.api) ? list.api : []) {
    if (!api || typeof api.id !== "string" || api.has_key !== true) continue;
    const model = modelSlug(api, "coding");
    if (!model) continue;
    const name = typeof api.name === "string" && api.name.trim() ? api.name.trim() : "API provider";
    options.push({
      id: `api:${api.id}`,
      label: name,
      model,
      class: "api",
      max_tokens: typeof api.max_tokens === "number" ? api.max_tokens : null,
      thinking: api?.models?.coding?.thinking ?? null,
    });
  }
  const adapters = Array.isArray(list?.adapters) ? list.adapters : [];
  for (const web of Array.isArray(list?.web) ? list.web : []) {
    if (!web || typeof web.id !== "string" || !web.id) continue;
    const adapter = adapters.find((item: any) => item && item.id === web.adapter_id);
    const label = typeof web.name === "string" && web.name.trim()
      ? web.name.trim()
      : typeof adapter?.name === "string" && adapter.name.trim()
        ? adapter.name.trim()
        : "Browser chat";
    options.push({ id: `web:${web.id}`, label, model: "Browser chat", class: "web" });
  }
  for (const kind of ["ollama", "lmstudio"] as const) {
    const cfg = list?.[kind];
    const model = cfg ? modelSlug(cfg, "coding") : "";
    if (!cfg || !model) continue;
    options.push({
      id: kind,
      label: kind === "ollama" ? "Ollama" : "LM Studio",
      model,
      class: "local",
      num_ctx: typeof cfg.num_ctx === "number" ? cfg.num_ctx : null,
      thinking: cfg?.models?.coding?.thinking ?? null,
    });
  }
  options.push({ id: "manual", label: "Manual relay", model: "Copy/paste", class: "manual" });
  return options;
}

/** AIQ-3: persist the reasoning-effort profile for the coding mode's current
 *  provider. Only API and local providers carry a profile — browser adapters
 *  expose no such control, and the picker never offers it there. */
async function setComposerEffort(effort: EffortLevel) {
  const s = getState();
  if (!s.settings) return;
  const selected = s.providerSelected;
  // Clone before editing: the store's settings object is never mutated in place.
  const providers = { ...s.settings.providers };
  if (selected.startsWith("api:")) {
    const id = selected.slice(4);
    providers.api = (providers.api ?? []).map((p) =>
      p.id === id ? { ...p, models: withModeThinking(p, "coding", effort) } : p,
    );
  } else if (selected === "ollama" || selected === "lmstudio") {
    const cfg = providers[selected];
    if (!cfg) return;
    providers[selected] = { ...cfg, models: withModeThinking(cfg, "coding", effort) };
  } else {
    return;
  }
  try {
    const next = await cmd.settingsSet({ ...s.settings, providers });
    setState({ settings: next });
    toast("success", `Reasoning effort for Coding set to ${effort} — forwarded where the provider supports it.`);
  } catch (e) {
    toast("error", `Could not save the effort profile: ${String(e)}`);
  }
}

function IdeasMenu(props: { onPick: (text: string) => void; onBrowseFiles: () => void }) {
  return (
    <div class="menu capsule-menu wide" role="menu" aria-label={t("composer.promptStarters")}>
      {STARTER_GROUPS.map((group) => (
        <div key={group.head}>
          <div class="menu-head">{group.head}</div>
          {group.items.map((item) => (
            <button role="menuitem" key={item.label} class="capsule-menu-item" onClick={() => props.onPick(item.text)}>
              <Icon name={item.icon} size={14} /> <span class="menu-item-name">{item.label}</span>
            </button>
          ))}
        </div>
      ))}
      <button role="menuitem" class="capsule-menu-item menu-cta capsule-menu-foot" onClick={props.onBrowseFiles}>
        <Icon name="folder" size={14} /> <span class="menu-item-name">{t("nav.browseProjectFiles")}</span>
      </button>
    </div>
  );
}

function EditorContextMenu(props: { docs: DocRec[]; workspaceReady: boolean; onAdd: (doc: DocRec) => void }) {
  return (
    <div class="menu capsule-menu editor-context-menu" role="menu" aria-label={t("composer.openEditorFiles")}>
      <div class="menu-head">{t("composer.shareEditorContext")}</div>
      {!props.workspaceReady ? <div class="menu-note">{t("composer.chooseFolderFirst")}</div> : null}
      {props.workspaceReady && props.docs.length === 0
        ? <div class="menu-note">{t("composer.noEditorDocuments")}</div>
        : null}
      {props.docs.map((doc) => (
        <button role="menuitem" class="capsule-menu-item" key={doc.path} title={doc.path} onClick={() => props.onAdd(doc)}>
          <Icon name="file" size={14} />
          <span class="menu-item-copy">
            <span class="editor-context-name menu-item-name">{docName(doc.path)}{docDirty(doc) ? " • unsaved" : ""}</span>
            <small class="editor-context-dir menu-item-hint">{docDir(doc.path) || "workspace root"}</small>
          </span>
        </button>
      ))}
      {props.docs.length > 0 ? (
        <div class="menu-note">Shares a snapshot of the current editor buffer, including unsaved changes at share time. To send only a selected range, select it in Files and use the share button there. At most {MAX_EDITOR_CONTEXT_ITEMS} files.</div>
      ) : null}
    </div>
  );
}

const MODE_OPTIONS: { value: string; label: string; hint: string; icon: IconName }[] = [
  { value: "ask_all", label: "Ask every time", hint: "safest", icon: "shield" },
  { value: "ask_writes", label: "Auto-approve reads", hint: "ask for writes", icon: "edit" },
  { value: "full_access", label: "Full access", hint: "inside workspace", icon: "lock" },
];

function ModeMenu({ value, onPick }: { value?: string; onPick: (mode: string) => void }) {
  return (
    <div class="menu capsule-menu" role="menu" aria-label={t("composer.permissionMode")}>
      <div class="menu-head">{t("composer.permissionMode")}</div>
      {MODE_OPTIONS.map((option) => {
        const selected = option.value === value;
        return (
          <button
            key={option.value}
            role="menuitem"
            class={`capsule-menu-item${selected ? " menu-checked" : ""}`}
            aria-current={selected ? "true" : undefined}
            onClick={() => onPick(option.value)}
          >
            <Icon name={option.icon} size={14} />
            <span class="menu-item-copy">
              <span class="menu-item-name">{option.label}</span>
              <small class="menu-item-hint">{option.hint}</small>
            </span>
            {selected ? <Icon name="check" size={14} /> : null}
          </button>
        );
      })}
    </div>
  );
}


export default Composer;


/** Native name for a reply-language override tag (bundled or pack). */
function replyLangLabel(tag: string): string {
  return BUNDLED_LOCALES.find((l) => l.tag === tag)?.nativeName ?? tag;
}
