// Shared error-explanation layer.
//
// Before this module an error reached the user only as the raw backend string
// inside a six-second toast ("Could not write file: ... (os error 5)") — with
// no explanation of what it means and no way to act on it. This module gives
// every error three things:
//
//   1. A plain-language explanation of what actually went wrong.
//   2. A fix suggestion when the problem is small or common (wrong key, full
//      disk, locked file, offline machine, a stopped task blocking a restore).
//   3. For everything else — genuinely unexpected, bug-shaped errors — the
//      route to reporting it: copy the local error log and open the Neelima
//      GitHub issue tracker with a prefilled report.
//
// Classification is deliberately frontend-side string matching: the backend
// returns plain `String` errors, and no IPC round-trip is needed to explain
// them. Unrecognised errors stay honest — they surface as "Neelima does not
// know this error" critical reports rather than invented explanations.

/** The public GitHub issue tracker this app reports critical errors to. */
export const ISSUE_TRACKER_URL = "https://github.com/abhinavdatta/Neelima/issues";

export type ErrorSeverity = "recoverable" | "critical";

export interface ErrorHelp {
  /** What the error actually means, in user language. */
  friendly: string;
  /** Steps the user can try themselves. Empty for critical errors. */
  fix: string[];
  /** `recoverable` = common/small, explained + fixable in place.
   *  `critical` = unknown or bug-shaped; offers copy-log + report-on-GitHub. */
  severity: ErrorSeverity;
  /** Stable machine id of the matched pattern (tests, telemetry-free logs). */
  category: string;
}

interface Rule {
  category: string;
  /** Every fragment, lower-cased, that must appear in the error text. */
  any: string[];
  friendly: string;
  fix: string[];
  severity?: ErrorSeverity;
}

// Ordered: the most specific rules first, because matching is substring-based
// on the lower-cased error text and broad fragments ("not found", "invalid")
// would otherwise swallow narrow cases. `(os error 5)` and `Permission denied`
// both hit the permissions rule regardless of the sentence around them.
const RULES: Rule[] = [
  // ---- provider credentials -------------------------------------------------
  {
    category: "auth",
    any: ["401", "403", "unauthorized", "forbidden", "invalid api key", "api key", "api-credential", "dpapi"],
    friendly: "The AI provider rejected Neelima's credentials for this request.",
    fix: [
      "Open Settings, Providers (or API Providers) and check the account sign-in or the API key.",
      "If the key was pasted by hand, re-copy it — a truncated or extra-space key is the most common cause.",
    ],
  },
  {
    category: "rate-limit",
    any: ["429", "rate limit", "too many requests", "quota"],
    friendly: "The AI provider is temporarily out of capacity or is limiting this account.",
    fix: [
      "Wait a short while and try again — this usually clears within minutes.",
      "If it keeps happening, check the provider's plan or usage dashboard.",
    ],
  },
  // ---- provider sign-in flows (before network: these mention timeouts too) -----
  {
    category: "provider-signin",
    any: ["sign-in timed out", "never called back", "session expired", "login expired", "sign in again", "logged out", "refresh token", "device code", "authorization code", "did not grant", "consent"],
    friendly: "The provider's sign-in state could not be confirmed or has expired.",
    fix: [
      "Open Settings, Providers and sign in to the provider again.",
      "Finish the sign-in inside its timeout window; the window closes if the flow is left waiting too long.",
    ],
  },
  // ---- browser-AI consent gate (a refusal, not a defect: the gate names its
  //      switch in every message; NCR-1c Task C) -----------------------------
  {
    category: "browser-ai-consent",
    any: [
      "browser ai emergency stop",
      "policy acknowledgement required",
      "browser ai connect permission",
      "browser ai send-prompts permission",
      "browser ai automation permission",
      "browser ai send-files permission",
      "browser ai send-page-context permission",
    ],
    friendly: "Neelima's browser-AI safety gate paused this task before the prompt was sent. Nothing left the app.",
    fix: [
      "Open Settings, Safety & Data, Browser AI, and acknowledge the integration policy for this provider (the acknowledgement is separate from the switches).",
      "Turn on the switches the message names (connect, send prompts, automation, and files or page context when attachments are used), then save Settings and send the prompt again.",
    ],
  },
  // ---- archives / import (before internal: a bad archive is the user's file) -----
  {
    category: "archive-version",
    any: ["newer app version", "version gate", "manifest integrity", "not a neelima", "corrupted archive", "checksum"],
    friendly: "The archive or file could not be accepted as a valid Neelima archive.",
    fix: [
      "Check that the file really is a Neelima export (.nelarchive).",
      "An export made by a newer Neelima version needs that newer version to import.",
    ],
  },
  // ---- skill provenance (a refusal, not a defect) --------------------------------
  {
    category: "skill-origin",
    any: ["no trustworthy github source", "cannot detach this skill", "manifest has no"],
    friendly: "Neelima could not verify where this skill came from, so it stays managed the way it is now.",
    fix: [
      "Only skills installed from a GitHub library can be detached or auto-updated; hand-placed skills keep being edited in place.",
    ],
  },
  // ---- bug-shaped errors ------------------------------------------------------------
  {
    category: "internal",
    any: ["panic", "crash", "acl", "not allowed from webview", "not initialized", "corrupted", "malformed", "internal error", "nonce", "bad or missing", "token blob", "unexpected caller", "rejected (bad"],
    friendly: "This looks like a defect inside Neelima itself, not something you did.",
    fix: [],
    severity: "critical",
  },
  // ---- validation-style messages (before network: rule text often names URLs) ------
  {
    category: "validation",
    any: ["must be", "must not", "must use", "must live", "invalid", "too short", "too long", "exceed", "out of range", "is required", "cannot be empty", "at most", "escapes the store", "unsafe path"],
    friendly: "Neelima refused the input because it breaks a documented rule — nothing was broken by this.",
    fix: [
      "Adjust the value the message names (a name, path, URL, size or time range) and try again.",
    ],
  },
  // ---- network ----------------------------------------------------------------
  {
    category: "network",
    any: ["timed out", "timeout", "request failed", "download failed", "upload failed", "connection refused", "failed to fetch", "network", "offline", "dns error", "temporarily unavailable", "unavailable", "502", "503", "504", "empty reply"],
    friendly: "Neelima could not reach the service it needed — most often the internet connection or the AI provider itself.",
    fix: [
      "Check that this computer is online (open any website to confirm).",
      "If you are online, the provider may be down; try again in a few minutes.",
    ],
  },
  // ---- filesystem ---------------------------------------------------------------
  {
    category: "permissions",
    any: ["permission denied", "os error 5", "eacces", "eperm", "access is denied", "not permitted", "read-only"],
    friendly: "Windows (or the folder) did not allow Neelima to read or change a file.",
    fix: [
      "Check that the file or folder is not marked read-only and that your Windows account may write to it.",
      "If the folder is inside a protected location (Program Files, Windows, another user's profile), move the workspace somewhere writable, e.g. Documents.",
    ],
  },
  {
    category: "file-in-use",
    any: ["os error 32", "sharing violation", "in use by another process", "being used by another"],
    friendly: "Another program is holding the file open, so Neelima could not save it.",
    fix: [
      "Close the program that has the file open (often an editor, a PDF viewer or a sync client) and try again.",
    ],
  },
  {
    category: "disk-full",
    any: ["os error 112", "enospc", "disk full", "no space left", "not enough space"],
    friendly: "The disk is full, so Neelima could not write the file.",
    fix: [
      "Free up space on the drive that holds the workspace (and the drive holding Neelima's app data), then try again.",
    ],
  },
  {
    category: "missing-file",
    any: ["os error 2", "enoent", "no such file", "not found", "does not exist", "could not find", "moved or deleted", "http 404"],
    friendly: "A file or folder Neelima needed is not where it was expected.",
    fix: [
      "If this was a workspace file, check whether it (or its folder) was moved, renamed or deleted outside Neelima.",
      "If the whole workspace moved, open Settings, Workspaces, and re-select the folder.",
    ],
  },
  {
    category: "file-conflict",
    any: ["changed on disk", "changed since review", "changed since you started", "newer contents"],
    friendly: "The file changed after editing started, so Neelima stopped to avoid overwriting the newer contents.",
    fix: [
      "Review the diff that is shown — it now compares your draft against the latest file — and apply it again if it still looks right.",
    ],
  },
  // ---- task / checkpoint interplay -----------------------------------------------
  {
    category: "task-running",
    any: ["a task is already running", "stop it first", "agent is already", "task already"],
    friendly: "Neelima is still running a task, and this action needs it stopped first.",
    fix: [
      "Stop the running task (Stop button in the chat header or Tasks panel), then retry the action.",
    ],
  },
  // ---- webview / desktop runtime ----------------------------------------------------
  {
    category: "unknown-provider",
    any: ["unknown provider", "no provider selected", "provider is not configured"],
    friendly: "The chat was sent to a provider Neelima no longer knows about.",
    fix: [
      "Pick a provider in the composer's provider chip, or re-add it under Settings, Providers.",
    ],
  },
  {
    category: "webview",
    any: ["webview2", "webview", "wry", "runtime component"],
    friendly: "The desktop rendering component Neelima runs inside is missing or failed.",
    fix: [
      "Install or repair the Microsoft Edge WebView2 Runtime from https://developer.microsoft.com/microsoft-edge/webview2/ and restart Neelima.",
    ],
    severity: "recoverable",
  },
  // ---- bug-shaped errors ---------------------------------------------------------------
  {
    category: "internal",
    any: ["panic", "crash", "acl", "not allowed from webview", "not initialized", "corrupted", "malformed", "internal error", "nonce", "bad or missing"],
    friendly: "This looks like a defect inside Neelima itself, not something you did.",
    fix: [],
    severity: "critical",
  },
];

const UNKNOWN: ErrorHelp = {
  friendly: "Neelima hit an error it does not recognise — this is likely a defect rather than something you did.",
  fix: [],
  severity: "critical",
  category: "unknown",
};

/** Classify a raw error string. Never throws; empty input still classifies. */
export function classifyError(raw: unknown): ErrorHelp {
  const text = String(raw ?? "").toLowerCase();
  if (!text.trim()) {
    return { ...UNKNOWN, friendly: "Neelima reported a problem without any detail — this is likely a defect." };
  }
  for (const rule of RULES) {
    if (rule.any.some((needle) => text.includes(needle))) {
      return {
        category: rule.category,
        friendly: rule.friendly,
        fix: rule.fix,
        severity: rule.severity ?? "recoverable",
      };
    }
  }
  return UNKNOWN;
}

/** One-line headline for a report title: first sentence, bounded. */
export function errorHeadline(raw: unknown, limit = 90): string {
  const text = String(raw ?? "").replace(/\s+/g, " ").trim();
  if (!text) return "Neelima reported an unspecified error";
  const firstSentence = text.split(/[.。!]/)[0] ?? text;
  const headline = firstSentence.length >= 8 ? firstSentence : text;
  return headline.length > limit ? `${headline.slice(0, limit - 1)}…` : headline;
}

/** Full detail block for a GitHub report body (raw error, bounded). */
export function errorDetailForReport(raw: unknown, limit = 1500): string {
  const text = String(raw ?? "").trim();
  return text.length > limit ? `${text.slice(0, limit - 1)}…` : text;
}

/** Read the local application log through the diagnostics command. */
export async function readDiagnostics(): Promise<{ log_path: string | null; logs: string[] }> {
  const { cmd } = await import("./tauri");
  return cmd.diagnosticsRead();
}

/** The text the "Copy error log" buttons place on the clipboard: a small
 *  header (version, OS, path) followed by the recorded log lines. */
export function logCopyText(diagnostics: { log_path: string | null; logs: string[] }): string {
  const header = [
    `Neelima error log (copied ${new Date().toISOString()})`,
    `Log file: ${diagnostics.log_path ?? "unavailable"}`,
    "Review before sharing: lines can contain paths or text from errors.",
    "---",
  ];
  return [...header, ...diagnostics.logs].join("\n");
}
