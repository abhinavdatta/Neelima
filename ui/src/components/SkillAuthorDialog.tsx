// Phase 3S-4a: AI-assisted skill authoring, isolated from the agent loop.
// The provider only ever returns a JSON draft. Rust owns the authoring state
// machine and validation; this dialog reviews a memory-only draft and creates
// nothing until the user explicitly clicks "Create skill".
//
// Phase 3S-4b-3 adds the web-provider consent surface. Every decision that can
// be checked without the DOM lives in `../authoring` (pure and unit-tested):
// which providers are genuinely usable, how frames are correlated with the
// server-issued request, and how each outcome is worded. This file only renders
// what that module returns, so no UI path can claim a send the backend did not
// confirm or a cancellation that retracted one.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "preact/hooks";
import { cmd, listen } from "../tauri";
import type { AuthoringProviderTarget } from "../tauri";
import { Button, ConfirmDialog, IconButton } from "./ui";
import { trapTab } from "../focusTrap";
import { LOCAL_SKILL_LIMITS, localSkillProblem, skillMarkdownName } from "../skills";
import type { Adapter, Settings } from "../types";
import type { SessionMode } from "../modeState";
import {
  authoringEventDisposition,
  describeAuthoringOutcome,
  isTerminalAuthoringStatus,
  webAuthoringPolicy,
  webProviderOptions,
} from "../authoring";
import type { AuthoringPresentation } from "../authoring";

export interface AuthoringProvider {
  id: string;
  label: string;
}

export interface SkillAuthorDialogProps {
  open: boolean;
  /** Local/manual providers. Web authoring is optioned separately from settings
   *  because it is Coding-only and needs the configured profile + adapter. */
  providers: AuthoringProvider[];
  /** The mode Rust currently owns. Web authoring is offered only for `coding`. */
  mode: SessionMode;
  settings: Settings | null;
  adapters: Adapter[];
  onClose: () => void;
  onCreated: () => void;
}

type Phase = "describe" | "preparing" | "consent" | "running" | "relay" | "review" | "creating";

interface Draft {
  files: Record<string, string>;
  name: string;
  description: string;
}

interface ConsentState {
  requestId: string;
  provider: AuthoringProviderTarget;
  prompt: string;
  newChat: boolean;
  requiresAcknowledgement: boolean;
  expiresInMs: number;
}

const errorText = (error: unknown) => (error instanceof Error ? error.message : String(error));

export function SkillAuthorDialog(props: SkillAuthorDialogProps) {
  const { open, providers, mode, settings, adapters, onClose, onCreated } = props;
  const [phase, setPhase] = useState<Phase>("describe");
  const [description, setDescription] = useState("");
  const [provider, setProvider] = useState(providers[0]?.id ?? "manual");
  const requestRef = useRef<string | null>(null);
  // 3S-4b-1: the request ID now comes from Rust, so an event can arrive before
  // the start promise resolves. Buffer those frames briefly and replay the
  // ones that match the server-issued ID exactly once.
  const pendingEvents = useRef<any[]>([]);
  const applyEventRef = useRef<(payload: any) => void>(() => {});
  // One terminal outcome per request: a late frame must not reopen a settled
  // request or let an old request update a newer one.
  const settled = useRef<Set<string>>(new Set());
  // Counts applied backend frames so a command response can tell whether a
  // newer frame already replaced the state it was about to write.
  const frameSeq = useRef(0);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [active, setActive] = useState("SKILL.md");
  const [relayPrompt, setRelayPrompt] = useState("");
  const [relayText, setRelayText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [outcome, setOutcome] = useState<AuthoringPresentation | null>(null);
  const [loginProfile, setLoginProfile] = useState<string | null>(null);
  const [consent, setConsent] = useState<ConsentState | null>(null);
  // The event listener is installed once per open, so it reads the consent
  // through a ref: a stale closure would lose the approved provider target for
  // the sign-in handoff.
  const consentRef = useRef<ConsentState | null>(null);
  const [agreed, setAgreed] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [listening, setListening] = useState(false);
  const [discard, setDiscard] = useState(false);
  const [copied, setCopied] = useState(false);
  const dialog = useRef<HTMLDivElement | null>(null);
  const describeRef = useRef<HTMLTextAreaElement | null>(null);
  const replyRef = useRef<HTMLTextAreaElement | null>(null);
  const editorRef = useRef<HTMLTextAreaElement | null>(null);
  const opener = useRef<HTMLElement | null>(null);

  const putConsent = (next: ConsentState | null) => {
    consentRef.current = next;
    setConsent(next);
  };

  const policy = webAuthoringPolicy(mode);
  const webOptions = useMemo(() => webProviderOptions(settings, adapters), [settings, adapters]);
  const availableWeb = webOptions.filter((option) => option.available);
  const unavailableWeb = webOptions.filter((option) => !option.available);
  const selectingWeb = provider.startsWith("web:");
  const webBlocked = selectingWeb && !policy.allowed;

  const reset = () => {
    requestRef.current = null;
    pendingEvents.current = [];
    settled.current = new Set();
    setPhase("describe");
    setDescription("");
    setDraft(null);
    setActive("SKILL.md");
    setRelayPrompt("");
    setRelayText("");
    setError(null);
    setOutcome(null);
    setLoginProfile(null);
    putConsent(null);
    setAgreed(false);
    setConfirming(false);
    setCancelling(false);
    setDiscard(false);
    setCopied(false);
  };

  useEffect(() => {
    if (!open) return;
    reset();
    setProvider(providers[0]?.id ?? "manual");
    // Only reset when the dialog opens, not on every provider-list identity.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // A profile can disappear or become invalid while the dialog is open. Keep the
  // selection pointing at something the backend would actually accept; the web
  // policy check still applies before any send.
  useEffect(() => {
    if (!open) return;
    const known = providers.some((item) => item.id === provider) || availableWeb.some((item) => item.id === provider);
    if (known) return;
    setProvider(providers[0]?.id ?? availableWeb[0]?.id ?? "manual");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, providers, availableWeb]);

  useEffect(() => {
    if (!open) return;
    let alive = true;
    let unlisten: (() => void) | null = null;
    setListening(false);
    const apply = (payload: any) => {
      frameSeq.current += 1;
      const status = String(payload.status ?? "");
      if (status === "preparing") {
        setPhase("preparing");
      } else if (status === "authorized") {
        // Consent consumed. Execution is confirmed by the backend, but the
        // prompt is not sent yet, so this is deliberately not a success state.
        setPhase("running");
      } else if (status === "submitting") {
        setPhase("running");
        setOutcome({
          tone: "info",
          headline: "Sending the approved prompt",
          detail: "The approved request is being submitted now. Cancelling from here is best-effort.",
          possiblySent: false,
          success: false,
        });
      } else if (status === "submitted") {
        setPhase("running");
        setOutcome(
          describeAuthoringOutcome({
            status: "submitted",
            confirmed: payload.confirmed === true,
            provider: payload.provider,
          }),
        );
      } else if (status === "consent_required") {
        // A fresh acknowledgement for the SAME request and prompt: new-chat was
        // not possible (or its result was ambiguous), so the earlier approval
        // cannot be reused and nothing may be sent until the user agrees.
        setPhase("consent");
        setAgreed(false);
        setConfirming(false);
        setOutcome(null);
        setError(
          payload.reason === "new_chat_failed"
            ? "Neelima could not start a new provider chat, so the conversation may be unchanged. Review the prompt again and confirm using the current conversation, or cancel."
            : null,
        );
        const current = consentRef.current;
        if (current) {
          putConsent({
            ...current,
            newChat: false,
            requiresAcknowledgement: true,
            expiresInMs: Number(payload.consent_expires_in_ms ?? current.expiresInMs),
          });
        }
      } else if (status === "relay") {
        setRelayPrompt(String(payload.prompt ?? ""));
        setPhase("relay");
      } else if (status === "done") {
        const next = payload.draft as Draft | undefined;
        if (!next?.files || typeof next.files !== "object") {
          setError("The provider returned an invalid draft.");
          setPhase("describe");
          finishRequest();
          return;
        }
        setDraft(next);
        const paths = Object.keys(next.files).sort((a, b) => a.localeCompare(b));
        setActive(paths.includes("SKILL.md") ? "SKILL.md" : paths[0] ?? "SKILL.md");
        setOutcome(null);
        setPhase("review");
      } else if (isTerminalAuthoringStatus(status)) {
        const presentation = describeAuthoringOutcome({
          status,
          message: payload.message,
          reason: payload.reason,
          confirmed: payload.confirmed === true,
          committed: payload.committed === true,
          provider: payload.provider,
        });
        setOutcome(presentation);
        setLoginProfile(
          status === "login_required" && consentRef.current?.provider?.profile_id
            ? consentRef.current.provider.profile_id
            : null,
        );
        // A terminal frame is worded by `describeAuthoringOutcome`, so an
        // unconfirmed send, a timeout and a committed cancellation never read
        // as "nothing was sent".
        setError(null);
        setPhase("describe");
        finishRequest();
      }
    };
    applyEventRef.current = apply;
    void listen("evt", (event: any) => {
      const payload = event?.payload;
      if (!payload || payload.kind !== "skill-authoring") return;
      const settledHere = typeof payload.request_id === "string" && settled.current.has(payload.request_id);
      const disposition = authoringEventDisposition(payload, requestRef.current, settledHere);
      if (disposition === "ignore") return;
      if (disposition === "buffer") {
        if (!requestRef.current) pendingEvents.current.push(payload);
        if (pendingEvents.current.length > 16) pendingEvents.current.shift();
        return;
      }
      apply(payload);
    }).then((stop) => {
      if (alive) {
        unlisten = stop;
        setListening(true);
      } else {
        stop();
      }
    });
    return () => {
      alive = false;
      unlisten?.();
      // Closing the parent Settings surface unmounts this panel without going
      // through `requestClose`, so an active request must still be released
      // here. A settled or created request has already cleared the id.
      const pending = requestRef.current;
      requestRef.current = null;
      if (pending) {
        void cmd.skillAuthorCancel(pending).catch(() => {});
      }
    };
    // `consent` is read for the login target only; the listener is installed
    // once per open so it never drops frames between turns.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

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
      if (phase === "describe") describeRef.current?.focus();
      else if (phase === "relay") replyRef.current?.focus();
      else if (phase === "review") editorRef.current?.focus();
    });
  }, [open, phase]);

  const activeFiles = draft?.files ?? {};
  const activeText = activeFiles[active] ?? "";
  const activeBytes = useMemo(() => new TextEncoder().encode(activeText).length, [activeText]);
  const activeCap = active === "SKILL.md" ? LOCAL_SKILL_LIMITS.skillMd : LOCAL_SKILL_LIMITS.file;
  const draftProblem = useMemo(
    () => (draft ? localSkillProblem(draft.files) : null),
    [draft],
  );

  if (!open) return null;

  function finishRequest() {
    const id = requestRef.current;
    if (id) settled.current.add(id);
    requestRef.current = null;
    pendingEvents.current = [];
  }

  const stopAuthoring = async () => {
    const id = requestRef.current;
    requestRef.current = null;
    if (id) {
      try {
        await cmd.skillAuthorCancel(id);
      } catch {
        // The request may already have finished; closing still discards the draft.
      }
    }
  };

  /** Explicit cancellation that keeps the dialog open so the backend's own
   *  `cancelled { committed }` frame can state whether sending had started. */
  const cancelRequest = async () => {
    const id = requestRef.current;
    if (!id) {
      onClose();
      return;
    }
    if (cancelling) return;
    setCancelling(true);
    setError(null);
    try {
      await cmd.skillAuthorCancel(id);
    } catch (cancelError) {
      setError(errorText(cancelError));
    } finally {
      setCancelling(false);
    }
    // Rust emits synchronously before returning, so a pending request has
    // already been settled above. If nothing arrived, the request had finished
    // on its own — never invent "nothing was sent" for it.
    if (requestRef.current === id && !settled.current.has(id)) {
      setOutcome({
        tone: "warn",
        headline: "Cancellation requested",
        detail:
          "Neelima stopped waiting. If sending had already started, the prompt may already have reached the provider; nothing is retracted or resent.",
        possiblySent: true,
        success: false,
      });
      finishRequest();
      setPhase("describe");
    }
  };

  const requestClose = () => {
    if (phase === "creating") return;
    if (phase === "preparing" || phase === "relay") {
      void stopAuthoring();
      onClose();
      return;
    }
    if (phase === "consent") {
      // Nothing can be sent while consent is pending, so this is a plain
      // release rather than a possibly-transmitted cancellation.
      void stopAuthoring();
      onClose();
      return;
    }
    if (phase === "running") {
      setDiscard(true);
      return;
    }
    if (phase === "review") {
      setDiscard(true);
      return;
    }
    onClose();
  };

  const generate = async () => {
    if (!description.trim()) {
      setError("Describe the skill you want before generating a draft.");
      return;
    }
    if (webBlocked) {
      setError(webAuthoringPolicy(mode).reason ?? "Web authoring is unavailable in this mode.");
      return;
    }
    setError(null);
    setDraft(null);
    setRelayPrompt("");
    setRelayText("");
    setOutcome(null);
    setLoginProfile(null);
    putConsent(null);
    setAgreed(false);
    pendingEvents.current = [];
    setPhase("preparing");
    try {
      const started = await cmd.skillAuthorStart(description, provider);
      const id = started?.request_id;
      if (!id) throw new Error("The backend did not return an authoring request ID.");
      requestRef.current = id;
      if (started.status === "awaiting_consent") {
        // The prompt is the server's; displaying it is the whole point of the
        // consent step and the frontend never substitutes its own text.
        putConsent({
          requestId: id,
          provider: started.provider ?? {
            profile_id: provider.startsWith("web:") ? provider.slice(4) : "",
            name: provider,
            url: "",
            adapter: "",
          },
          prompt: String(started.prompt ?? ""),
          newChat: started.new_chat !== false,
          requiresAcknowledgement: started.requires_acknowledgement === true,
          expiresInMs: Number(started.consent_expires_in_ms ?? 300_000),
        });
        setPhase("consent");
      }
      // Replay only frames for this exact server-issued request, once.
      const buffered = pendingEvents.current;
      pendingEvents.current = [];
      for (const payload of buffered) {
        if (payload.request_id === id) applyEventRef.current(payload);
      }
    } catch (startError) {
      requestRef.current = null;
      pendingEvents.current = [];
      setPhase("describe");
      setError(errorText(startError));
    }
  };

  const approveAndSend = async () => {
    const id = requestRef.current;
    const current = consent;
    if (!id || !current) {
      setError("No pending web authoring request to confirm.");
      return;
    }
    if (current.requiresAcknowledgement && !agreed) {
      setError("Confirm that the prompt may use the provider conversation that is already open.");
      return;
    }
    if (confirming) return;
    setConfirming(true);
    setError(null);
    setOutcome(null);
    const seqAtConfirm = frameSeq.current;
    try {
      if (current.requiresAcknowledgement) await cmd.skillAuthorAcknowledge(id);
      // One-shot: the backend consumes the consent, moves to Preparing and
      // starts the silent run. A second confirm is refused server-side.
      await cmd.skillAuthorConfirm(id);
      // Execution can already have reported `authorized`/`submitting`/
      // `submitted` before this promise resolved. Those frames are newer and
      // authoritative; the neutral placeholder must never overwrite them.
      if (frameSeq.current !== seqAtConfirm) {
        if (requestRef.current === id) setPhase("running");
        return;
      }
      setPhase("running");
      // The command's `started` means the consent was consumed and the silent
      // run was spawned — never that the provider received anything. This
      // placeholder therefore claims neither a send nor the absence of one; the
      // backend's `submitting`/`submitted`/terminal frames replace it.
      setOutcome({
        tone: "info",
        headline: "Starting the approved request",
        detail:
          "Neelima is preparing the provider page. Sending, if it starts, is reported below; cancelling from here is best-effort.",
        possiblySent: true,
        success: false,
      });
    } catch (confirmError) {
      const text = errorText(confirmError);
      setError(text);
      // Expiry/invalidation already produced their own frame; this only keeps
      // the dialog usable when the rejection arrives first.
      setPhase("consent");
    } finally {
      setConfirming(false);
    }
  };

  const openLogin = async () => {
    const profileId = loginProfile || consentRef.current?.provider.profile_id;
    if (!profileId) return;
    try {
      await cmd.providersLogin(profileId);
    } catch (loginError) {
      setError(errorText(loginError));
    }
  };

  const sendRelay = async () => {
    const id = requestRef.current;
    if (!id) {
      setError("No authoring request is waiting for a reply.");
      return;
    }
    if (!relayText.trim()) {
      setError("Paste the provider's reply before sending it.");
      return;
    }
    setError(null);
    setPhase("preparing");
    try {
      await cmd.skillAuthorReply(id, relayText);
      setRelayText("");
    } catch (replyError) {
      setPhase("relay");
      setError(errorText(replyError));
    }
  };

  const createSkill = async () => {
    if (!draft) return;
    const problem = localSkillProblem(draft.files);
    if (problem) {
      setError(problem);
      return;
    }
    setPhase("creating");
    setError(null);
    try {
      // The only write in this flow. Rust validates the complete reviewed map
      // again through the same writer used by the manual editor.
      await cmd.skillLocalCreate(draft.files);
      finishRequest();
      onCreated();
      onClose();
    } catch (createError) {
      setPhase("review");
      setError(errorText(createError));
    }
  };

  const editFile = (value: string) => {
    if (!draft) return;
    setDraft({ ...draft, files: { ...draft.files, [active]: value } });
    setError(null);
  };

  const copyPrompt = async () => {
    try {
      await navigator.clipboard.writeText(relayPrompt);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setError("Could not copy automatically. Select the prompt text and copy it.");
    }
  };

  const discardIsRunning = phase === "running";
  const consentMinutes = consent ? Math.max(1, Math.round(consent.expiresInMs / 60_000)) : 5;
  const outcomeClass =
    outcome?.tone === "error"
      ? "skill-editor-error"
      : outcome?.tone === "success"
        ? "skill-author-outcome-ok"
        : "skill-author-outcome";

  return (
    <>
      <div class="modal-backdrop" onClick={requestClose}>
        <div
          class="modal skill-editor skill-author"
          role="dialog"
          aria-modal="true"
          aria-labelledby="skill-author-title"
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
            <h2 id="skill-author-title">Draft a skill with AI</h2>
            <IconButton icon="close" label="Close skill authoring" onClick={requestClose} />
          </div>

          {outcome ? (
            <div class={outcomeClass} role={outcome.tone === "error" ? "alert" : "status"}>
              <p><b>{outcome.headline}</b></p>
              <p>{outcome.detail}</p>
              {loginProfile ? (
                <Button variant="secondary" onClick={() => void openLogin()}>
                  Open provider sign-in
                </Button>
              ) : null}
            </div>
          ) : null}

          {phase === "describe" ? (
            <div class="skill-editor-create">
              <label class="skill-editor-field">
                <span>Describe the skill</span>
                <textarea
                  ref={describeRef}
                  rows={6}
                  value={description}
                  placeholder="What should this skill help with, and when should Neelima use it?"
                  onInput={(event: any) => {
                    setDescription(event.currentTarget.value);
                    setError(null);
                  }}
                />
              </label>
              <label class="skill-editor-field">
                <span>Provider</span>
                <select
                  aria-label="Authoring provider"
                  value={provider}
                  onChange={(event: any) => {
                    setProvider(event.currentTarget.value);
                    setError(null);
                  }}
                >
                  <optgroup label="On this machine / manual">
                    {providers.map((item) => (
                      <option value={item.id} key={item.id}>{item.label}</option>
                    ))}
                  </optgroup>
                  {policy.allowed && availableWeb.length > 0 ? (
                    <optgroup label="Web provider (Coding mode)">
                      {availableWeb.map((item) => (
                        <option value={item.id} key={item.id}>{item.label} — {item.adapter}</option>
                      ))}
                    </optgroup>
                  ) : null}
                </select>
              </label>
              {policy.allowed ? (
                availableWeb.length === 0 ? (
                  <p class="dim skill-editor-note">
                    No web provider is configured. Add one in Settings → Providers to author with a
                    web chat.
                  </p>
                ) : (
                  <p class="dim skill-editor-note">
                    A web provider sends the exact prompt to that provider's chat and is asked to
                    return a skill draft. You will see the prompt and approve it before anything is
                    sent.
                  </p>
                )
              ) : (
                <p class="dim skill-editor-note">{policy.reason}</p>
              )}
              {unavailableWeb.length > 0 ? (
                <p class="dim skill-editor-note" role="status">
                  Unavailable: {unavailableWeb.map((item) => `${item.label} — ${item.unavailableReason}`).join("; ")}
                </p>
              ) : null}
              {selectingWeb && consent === null ? (
                <p class="dim skill-editor-note">
                  Web authoring is separate from a normal chat: it never creates a task, and nothing
                  is saved until you create the skill.
                </p>
              ) : null}
              <p class="dim skill-editor-note">
                The AI writes ordinary skill text only. It cannot run tools, open the workspace,
                create tasks or save a skill. You review every file before anything is created.
              </p>
            </div>
          ) : null}

          {phase === "preparing" ? (
            <div class="skill-author-working" aria-live="polite">
              <p><b>Waiting for a skill draft…</b></p>
              <p class="dim">Nothing has been saved. You can cancel at any time.</p>
            </div>
          ) : null}

          {phase === "consent" && consent ? (
            <div class="skill-author-consent">
              <p>
                <b>Send to {consent.provider.name}</b>
                {consent.provider.adapter ? <span class="dim"> · {consent.provider.adapter}</span> : null}
              </p>
              {consent.provider.url ? <p class="dim skill-author-url">{consent.provider.url}</p> : null}
              <label class="skill-editor-field">
                <span>Exact prompt that will be sent</span>
                <textarea
                  readOnly
                  rows={9}
                  value={consent.prompt}
                  aria-label="Exact prompt to send"
                  spellcheck={false}
                />
              </label>
              {consent.requiresAcknowledgement ? (
                <label class="skill-author-ack">
                  <input
                    type="checkbox"
                    aria-label="Use my current provider conversation"
                    checked={agreed}
                    onChange={(event: any) => {
                      setAgreed(event.currentTarget.checked);
                      setError(null);
                    }}
                  />
                  <span>
                    Use the provider conversation that is already open. Neelima could not create a
                    new chat, so the prompt would continue in the current conversation.
                  </span>
                </label>
              ) : null}
              <p class="dim skill-editor-note">
                Approving sends this exact prompt once, to this provider only. The approval expires in{" "}
                {consentMinutes} minutes; after that you must review and approve again. Nothing is
                saved until you create the skill.
              </p>
            </div>
          ) : null}

          {phase === "running" ? (
            <div class="skill-author-working" aria-live="polite">
              <p><b>{outcome?.headline ?? "Executing the approved request…"}</b></p>
              <p class={outcome?.tone === "warn" ? "skill-author-warn" : "dim"}>
                {outcome?.detail ?? "Nothing is saved until you create the skill."}
              </p>
              <p class="dim">Cancelling stops waiting, but cannot retract a prompt already sent.</p>
            </div>
          ) : null}

          {phase === "relay" ? (
            <div class="skill-author-relay">
              <p class="dim">
                This authoring request uses manual relay. Copy the prompt into a provider chat,
                then paste the full reply below. The reply must be the JSON draft.
              </p>
              <label class="skill-editor-field">
                <span>Prompt to send</span>
                <textarea readOnly rows={7} value={relayPrompt} aria-label="Authoring prompt" />
              </label>
              <div class="skill-author-relay-actions">
                <button class="ghost" onClick={() => void copyPrompt()}>{copied ? "Copied" : "Copy prompt"}</button>
              </div>
              <label class="skill-editor-field">
                <span>Provider reply (JSON)</span>
                <textarea
                  ref={replyRef}
                  rows={8}
                  value={relayText}
                  aria-label="Paste provider reply"
                  placeholder='{"files":{"SKILL.md":"---\nname: …\n---\n…"}}'
                  onInput={(event: any) => {
                    setRelayText(event.currentTarget.value);
                    setError(null);
                  }}
                />
              </label>
            </div>
          ) : null}

          {phase === "review" || phase === "creating" ? (
            <div class="skill-editor-body">
              <div class="skill-editor-files">
                <span class="skill-editor-files-head">Generated files</span>
                {Object.keys(activeFiles).sort().map((path) => (
                  <div class={`skill-file-row ${path === active ? "active" : ""}`} key={path}>
                    <button class="ghost skill-file-open" onClick={() => setActive(path)} aria-pressed={path === active}>
                      {path}
                    </button>
                  </div>
                ))}
                <p class="dim skill-editor-limits">
                  Memory only · {Object.keys(activeFiles).length}/{LOCAL_SKILL_LIMITS.files} files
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
                  aria-label={`Review ${active}`}
                  value={activeText}
                  spellcheck={false}
                  onInput={(event: any) => editFile(event.currentTarget.value)}
                />
                {active === "SKILL.md" ? (
                  <p class="dim skill-editor-note">
                    Frontmatter needs a non-empty <code>name:</code>. Detected name:{" "}
                    <b>{skillMarkdownName(activeText) || "missing"}</b>
                  </p>
                ) : null}
                {draft ? (
                  <p class="dim skill-editor-note">
                    Draft: {draft.name}{draft.description ? ` — ${draft.description}` : ""}
                  </p>
                ) : null}
              </div>
            </div>
          ) : null}

          {error ? <p class="skill-editor-error" role="alert">{error}</p> : null}
          {draftProblem && phase === "review" ? (
            <p class="skill-editor-error" role="status">{draftProblem}</p>
          ) : null}

          <div class="skill-editor-actions">
            <span class="dim skill-editor-status">
              {phase === "describe"
                ? outcome
                  ? "Start a new request when you are ready."
                  : "Nothing is written until you create the skill."
                : phase === "preparing"
                  ? "Generating a memory-only draft."
                  : phase === "consent"
                    ? "Review the exact prompt before approving."
                    : phase === "running"
                      ? "Waiting for the provider."
                      : phase === "relay"
                        ? "Waiting for the provider reply."
                        : "Review every file, then create the skill explicitly."}
            </span>
            <Button variant="secondary" onClick={requestClose} disabled={phase === "creating"}>
              {phase === "running" ? "Cancel request" : "Close"}
            </Button>
            {phase === "describe" ? (
              <Button
                variant="primary"
                onClick={() => void generate()}
                disabled={!listening || webBlocked}
              >
                {listening ? "Generate draft" : "Preparing…"}
              </Button>
            ) : null}
            {phase === "consent" ? (
              <Button
                variant="primary"
                onClick={() => void approveAndSend()}
                disabled={confirming || cancelling || (!!consent?.requiresAcknowledgement && !agreed)}
              >
                {confirming ? "Approving…" : "Approve and send"}
              </Button>
            ) : null}
            {phase === "relay" ? (
              <Button variant="primary" onClick={() => void sendRelay()} disabled={!relayText.trim()}>
                Send reply
              </Button>
            ) : null}
            {phase === "review" || phase === "creating" ? (
              <Button
                variant="primary"
                onClick={() => void createSkill()}
                disabled={phase === "creating" || !!draftProblem}
              >
                {phase === "creating" ? "Creating…" : "Create skill"}
              </Button>
            ) : null}
          </div>
        </div>
      </div>

      <ConfirmDialog
        open={discard}
        title={discardIsRunning ? "Cancel this authoring request?" : "Discard AI draft?"}
        message={
          discardIsRunning
            ? "Neelima will stop waiting and release the provider window. If sending already started, the prompt may already have reached the provider — nothing is retracted or resent."
            : "The generated draft exists only in memory. Closing now leaves the skill library unchanged."
        }
        confirmLabel={discardIsRunning ? "Cancel request" : "Discard draft"}
        danger
        onConfirm={() => {
          setDiscard(false);
          if (discardIsRunning) void cancelRequest();
          else onClose();
          return true;
        }}
        onCancel={() => setDiscard(false)}
      />
    </>
  );
}

export default SkillAuthorDialog;
