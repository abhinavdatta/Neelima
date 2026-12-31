// AIQ-4: browser AI consent state — defaults, permission metadata (pure).
//
// Six permissions are independent and stored separately; they are never
// combined into one broad consent. Defaults preserve today's behavior for
// what already exists (connecting web providers and sending prompts) while
// everything the AIQ-4 prompt adds is OFF by default:
//   detect_subscription=false, send_page_context=false, send_files=false,
//   automate_ui=false. emergency_stop=false by default; when true the
//   backend refuses EVERY browser-AI action regardless of the switches.

export interface PolicyAck {
  version: string;
  /** Unix ms when the user acknowledged that policy version. */
  at: number;
}

/** AIQ-4C: version of Neelima's integration acknowledgement. MUST match
 *  `webprov::BROWSER_AI_POLICY_VERSION` in Rust — a bump on either side
 *  re-requests acknowledgement before the next browser prompt. */
export const BROWSER_AI_POLICY_VERSION = "2026-12-28";

export interface BrowserAiSettings {
  connect_provider?: boolean;
  detect_subscription?: boolean;
  send_prompts?: boolean;
  send_page_context?: boolean;
  send_files?: boolean;
  automate_ui?: boolean;
  /** AIQ-4C: halts every browser-AI action until turned off. */
  emergency_stop?: boolean;
  /** Per-provider acknowledgement records, keyed by provider id. */
  policy_ack?: Record<string, PolicyAck>;
}

export interface BrowserAiPermissionMeta {
  id: keyof Omit<BrowserAiSettings, "policy_ack">;
  index: number;
  label: string;
  description: string;
  /** Rendered as a "restricted" chip and given a stronger warning. */
  restricted?: boolean;
  /** Rendered as an "off by default" chip. */
  offByDefault?: boolean;
}

export const BROWSER_AI_PERMISSIONS: BrowserAiPermissionMeta[] = [
  {
    id: "connect_provider",
    index: 1,
    label: "Connect this provider",
    description:
      "Allows Neelima to talk to the browser extension for this provider. Turning it off pauses the integration for this provider only.",
  },
  {
    id: "detect_subscription",
    index: 2,
    label: "Detect subscription / plan label",
    description:
      "Reads only the visible plan text (for example a \"Plus\" label) in the provider's own UI. Requires explicit informed consent, is revocable at any time, and never grants API access, quota, or permission to bypass provider limits.",
    offByDefault: true,
  },
  {
    id: "send_prompts",
    index: 3,
    label: "Send prompts",
    description:
      "Your typed prompts are sent to the provider through your logged-in session. Turning this off pauses all browser AI prompts.",
  },
  {
    id: "send_page_context",
    index: 4,
    label: "Send page context",
    description:
      "Text of the current page can be attached to prompts when you ask for it. Off means page content is never attached.",
    offByDefault: true,
  },
  {
    id: "send_files",
    index: 5,
    label: "Send files or attachments",
    description:
      "Files are only sent when this permission is on AND you attach them to a message.",
    offByDefault: true,
  },
  {
    id: "automate_ui",
    index: 6,
    label: "Automate provider UI interactions",
    description:
      "Lets Neelima operate the provider's interface (typing, clicking) on your behalf. Provider restrictions or bans are possible if an integration violates the provider's policies. Human-verification walls always pause automation — they are never bypassed.",
    restricted: true,
    offByDefault: true,
  },
];

export type NormalizedBrowserAi = Required<Omit<BrowserAiSettings, "policy_ack">> & {
  policy_ack: Record<string, PolicyAck>;
};

/** Normalize any saved payload into the documented defaults. Unknown values
 *  fall back to the safe default — never to "on". */
export function normalizeBrowserAi(value: unknown): NormalizedBrowserAi {
  const raw = (value && typeof value === "object" && !Array.isArray(value) ? value : {}) as Record<string, unknown>;
  const bool = (key: keyof Omit<BrowserAiSettings, "policy_ack">, fallback: boolean): boolean =>
    typeof raw[key] === "boolean" ? (raw[key] as boolean) : fallback;
  const acks: Record<string, PolicyAck> = {};
  const rawAcks = raw.policy_ack;
  if (rawAcks && typeof rawAcks === "object" && !Array.isArray(rawAcks)) {
    for (const [provider, entry] of Object.entries(rawAcks as Record<string, unknown>)) {
      if (!entry || typeof entry !== "object") continue;
      const e = entry as Record<string, unknown>;
      if (typeof e.version === "string" && e.version.trim() && typeof e.at === "number") {
        acks[provider] = { version: e.version, at: e.at };
      }
    }
  }
  return {
    connect_provider: bool("connect_provider", true),
    detect_subscription: bool("detect_subscription", false),
    send_prompts: bool("send_prompts", true),
    send_page_context: bool("send_page_context", false),
    send_files: bool("send_files", false),
    automate_ui: bool("automate_ui", false),
    emergency_stop: bool("emergency_stop", false),
    policy_ack: acks,
  };
}
