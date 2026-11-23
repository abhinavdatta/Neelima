// Phase 3S-4b-3: pure decisions for web skill authoring.
//
// Rust owns the state machine, the consent, the prompt and the execution. These
// helpers only decide what the UI may *show*: which providers are genuinely
// usable, how an authoring frame is correlated with the current request, and how
// each backend outcome is presented. Keeping them free of DOM and Tauri code is
// what makes the honesty rules (no success before the backend says so, no
// "nothing was sent" after a committed cancellation) testable.
import type { Adapter, Settings, WebProfile } from "./types";
import type { SessionMode } from "./modeState";

export interface WebAuthoringOption {
  /** Provider id in the backend form: `web:<profile id>`. */
  id: string;
  profileId: string;
  label: string;
  adapter: string;
  url: string;
  available: boolean;
  unavailableReason?: string;
}

export interface WebAuthoringPolicy {
  allowed: boolean;
  reason?: string;
}

/** Web authoring is Coding-only (decision 2A). Local/manual authoring is not
 *  gated, so this policy is consulted only for the web group. */
export function webAuthoringPolicy(mode: SessionMode | null | undefined): WebAuthoringPolicy {
  if (mode === "coding") return { allowed: true };
  return {
    allowed: false,
    reason:
      mode === "study" || mode === "none"
        ? "Web authoring is available in Coding mode only. Switch to Coding to send a skill prompt to a web provider."
        : "The active mode is not known yet, so web authoring is unavailable.",
  };
}

function withinAllowedDomain(url: string, allowedDomain: string | undefined): boolean {
  if (!allowedDomain) return false;
  try {
    const parsed = new URL(url);
    const allowed = allowedDomain.trim().replace(/^\.+/, "").toLowerCase();
    if (!allowed) return false;
    if (parsed.protocol !== "https:") return false;
    if (parsed.username || parsed.password) return false;
    if (parsed.port && parsed.port !== "443") return false;
    const host = parsed.hostname.toLowerCase();
    return host === allowed || host.endsWith(`.${allowed}`);
  } catch {
    return false;
  }
}

/** The URL the backend would actually mount for this profile. */
export function effectiveProviderUrl(profile: WebProfile, adapters: Adapter[]): string | null {
  const adapter = adapters.find((item) => item.id === profile.adapter_id);
  if (!adapter) return null;
  return profile.url || adapter.url || null;
}

/** Every configured web profile, with the same availability rule Rust applies at
 *  `start` (profile + adapter present, HTTPS URL inside the allowed domain).
 *  Unavailable profiles are reported (so the UI can explain) but must never be
 *  offered as a choice. */
export function webProviderOptions(
  settings: Settings | null | undefined,
  adapters: Adapter[] | null | undefined,
): WebAuthoringOption[] {
  const profiles = settings?.providers?.web ?? [];
  const list = adapters ?? [];
  return profiles.map((profile) => {
    const adapter = list.find((item) => item.id === profile.adapter_id);
    if (!adapter) {
      return {
        id: `web:${profile.id}`,
        profileId: profile.id,
        label: profile.name,
        adapter: profile.adapter_id,
        url: "",
        available: false,
        unavailableReason: `Adapter "${profile.adapter_id}" is not installed.`,
      };
    }
    const url = profile.url || adapter.url || "";
    const available = withinAllowedDomain(url, adapter.allowed_domain);
    return {
      id: `web:${profile.id}`,
      profileId: profile.id,
      label: profile.name,
      adapter: adapter.name,
      url,
      available,
      ...(available
        ? {}
        : {
            unavailableReason:
              "The provider URL must be HTTPS and stay within the adapter's allowed domain.",
          }),
    };
  });
}

/** Authoring frames are only ever applied to the request the server issued. */
export type AuthoringEventDisposition = "apply" | "buffer" | "ignore";

export function authoringEventDisposition(
  payload: any,
  currentRequestId: string | null,
  settled: boolean,
): AuthoringEventDisposition {
  if (!payload || payload.kind !== "skill-authoring") return "ignore";
  if (typeof payload.request_id !== "string" || !payload.request_id) return "ignore";
  if (!currentRequestId) return "buffer";
  if (payload.request_id !== currentRequestId) return "ignore";
  // One terminal outcome per request: a delayed frame must not reopen or
  // overwrite what the backend already settled.
  return settled ? "ignore" : "apply";
}

const TERMINAL_STATUSES = new Set([
  "done",
  "error",
  "timed_out",
  "cancelled",
  "expired",
  "invalidated",
  "login_required",
]);

export function isTerminalAuthoringStatus(status: unknown): boolean {
  return typeof status === "string" && TERMINAL_STATUSES.has(status);
}

/** The six generic provider notifications a silent authoring run can produce.
 *  They stay on the shared `evt` bus (login and bridge information must still
 *  reach the authoring dialog) but carry `silent: true` so the normal Chat
 *  surface ignores them. */
export const SILENT_PROVIDER_KINDS = [
  "provider-login-required",
  "provider-login-unverified",
  "provider-bridge-unreachable",
  "provider-page-ready",
  "provider-mounted",
  "provider-unmounted",
  "assistant-captured",
] as const;

export function isSilentAuthoringNotification(payload: any): boolean {
  if (!payload || payload.silent !== true) return false;
  return (SILENT_PROVIDER_KINDS as readonly string[]).includes(String(payload.kind));
}

export type AuthoringTone = "info" | "warn" | "error" | "success";

export interface AuthoringPresentation {
  tone: AuthoringTone;
  headline: string;
  detail: string;
  /** The prompt may already be with the provider. Never claim otherwise. */
  possiblySent: boolean;
  /** Only a completed draft may be presented as success. */
  success: boolean;
}

export interface AuthoringFrame {
  status?: string;
  message?: string;
  reason?: string;
  confirmed?: boolean;
  committed?: boolean;
  provider?: string;
}

const providerName = (frame: AuthoringFrame) => frame.provider || "the provider";

/** One place that decides how each backend outcome reads. The uncertain states
 *  (`submitted` unconfirmed, `timed_out`, `cancelled.committed`, `error` after a
 *  send) are deliberately not success and deliberately do not claim the prompt
 *  was unsent. */
export function describeAuthoringOutcome(frame: AuthoringFrame): AuthoringPresentation {
  switch (frame.status) {
    case "done":
      return {
        tone: "success",
        headline: "Draft ready",
        detail: "The provider returned a draft. Review every file before creating the skill.",
        possiblySent: true,
        success: true,
      };
    case "submitted":
      return frame.confirmed === true
        ? {
            tone: "info",
            headline: `Prompt sent to ${providerName(frame)}`,
            detail: "Waiting for the reply. Nothing is saved until you create the skill.",
            possiblySent: true,
            success: false,
          }
        : {
            tone: "warn",
            headline: "Prompt sent — delivery not confirmed",
            detail:
              `${providerName(frame)} did not confirm the prompt entered the conversation. ` +
              "Neelima keeps waiting and will not resend it. Check the provider conversation if no reply arrives.",
            possiblySent: true,
            success: false,
          };
    case "timed_out":
      return {
        tone: "error",
        headline: "Authoring timed out",
        detail:
          "The prompt outcome is unknown: it may already be in the provider conversation. " +
          "Neelima did not resend it. Check the conversation, then start a new request if you want to try again.",
        possiblySent: true,
        success: false,
      };
    case "cancelled":
      return frame.committed === true
        ? {
            tone: "warn",
            headline: "Cancelled after sending started",
            detail:
              `The request was cancelled, but the prompt may already have reached ${providerName(frame)}. ` +
              "Nothing is retracted or resent. Check the provider conversation.",
            possiblySent: true,
            success: false,
          }
        : {
            tone: "info",
            headline: "Cancelled before sending",
            detail: "Nothing was sent to the provider.",
            possiblySent: false,
            success: false,
          };
    case "expired":
      return {
        tone: "info",
        headline: "Consent expired",
        detail: "The 5-minute consent window elapsed before sending. Nothing was sent.",
        possiblySent: false,
        success: false,
      };
    case "invalidated":
      return {
        tone: "warn",
        headline: "Authorisation invalidated",
        detail:
          frame.message ||
          "The mode or the provider configuration changed after you approved, so Neelima refused to send.",
        possiblySent: false,
        success: false,
      };
    case "login_required":
      return {
        tone: "warn",
        headline: "Sign-in required",
        detail:
          frame.message ||
          `Sign in to ${providerName(frame)} in its provider window, then start the authoring request again.`,
        possiblySent: false,
        success: false,
      };
    case "error":
    default:
      return {
        tone: "error",
        headline: "Authoring failed",
        detail:
          (frame.message || "The provider exchange failed.") +
          " If this happened after the prompt was submitted, the provider may still have received it — check the conversation. Neelima will not resend.",
        possiblySent: true,
        success: false,
      };
  }
}
