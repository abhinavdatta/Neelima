// AIQ-3: capability badges and switch-warning text for the chatbar model
// picker (pure).
//
// Provenance rules (never fabricated):
//   - values the user configured (context chars, max tokens, thinking) are
//     "user-declared"
//   - tags derived from the model id by modelCapabilities.ts are "inferred"
//   - browser-adapter providers show "UI-observed" for what the integration
//     can see, and unknown stays unknown
//   - a subscription or browser label NEVER implies API access or quotas

import { modelTags } from "../modelCapabilities";

export type CapabilityProvenance =
  | "provider-reported"
  | "official docs"
  | "UI-observed"
  | "user-declared"
  | "inferred"
  | "unknown";

export interface CapabilityBadge {
  label: string;
  provenance: CapabilityProvenance;
  /** False renders the dashed "unknown" badge. */
  known: boolean;
}

/** Minimal provider option shape the picker feeds in (superset of the
 *  Composer's codingProviderOptions rows). */
export interface PickerOption {
  id: string;
  label: string;
  model?: string | null;
  /** Provider class: hosted API, browser adapter, local runtime, manual. */
  class: "api" | "web" | "local" | "manual";
  /** User-configured capability hints from the provider settings (may be absent). */
  num_ctx?: number | null;
  max_tokens?: number | null;
  thinking?: string | null;
}

function compactCtx(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(n % 1_000_000 === 0 ? 0 : 1)}M`;
  if (n >= 1_000) return `${Math.round(n / 1_000)}k`;
  return String(n);
}

function inferredTagBadges(model: string | null | undefined): CapabilityBadge[] {
  const id = (model ?? "").trim();
  if (!id) return [];
  return modelTags(id).map((tag) => ({
    label: tag.label.toLowerCase(),
    provenance: "inferred" as const,
    known: true,
  }));
}

/** Build the badge list for one provider option. Order: context, thinking,
 *  inferred capability tags, transport badge. Max 4 + provenance stays with
 *  each badge so nothing is presented without its source. */
export function capabilityBadges(option: PickerOption): CapabilityBadge[] {
  const badges: CapabilityBadge[] = [];

  if (typeof option.num_ctx === "number" && option.num_ctx > 0) {
    badges.push({ label: `ctx ${compactCtx(option.num_ctx)}`, provenance: "user-declared", known: true });
  } else if (typeof option.max_tokens === "number" && option.max_tokens > 0) {
    badges.push({ label: `out cap ${compactCtx(option.max_tokens)}`, provenance: "user-declared", known: true });
  } else {
    badges.push({ label: "ctx unknown", provenance: "unknown", known: false });
  }

  if (typeof option.thinking === "string" && option.thinking.trim()) {
    badges.push({ label: `effort ${option.thinking.trim().toLowerCase()}`, provenance: "user-declared", known: true });
  } else {
    badges.push({ label: "effort unknown", provenance: "unknown", known: false });
  }

  for (const badge of inferredTagBadges(option.model)) {
    if (badges.length >= 4) break;
    badges.push(badge);
  }

  if (option.class === "web") {
    badges.push({ label: "browser session", provenance: "UI-observed", known: true });
  } else if (option.class === "local") {
    badges.push({ label: "local runtime", provenance: "user-declared", known: true });
  }
  return badges;
}

export const PROVENANCE_TITLES: Record<CapabilityProvenance, string> = {
  "provider-reported": "Reported by the provider itself.",
  "official docs": "From the provider's official documentation.",
  "UI-observed": "Observed in the provider's own UI — may be stale; never a claim about API access or quota.",
  "user-declared": "Configured by you in provider settings.",
  inferred: "Derived from the model id by naming patterns — a hint, not a provider statement.",
  unknown: "Not confirmed by any source. Neelima shows unknown instead of guessing.",
};

const CLASS_LABEL: Record<PickerOption["class"], string> = {
  api: "Hosted API provider",
  web: "Browser AI (extension)",
  local: "Local runtime",
  manual: "Manual relay",
};

/**
 * Reasoning-effort support: only API/local providers whose model tags as
 * reasoning-capable get a real effort control. Browser adapters expose no
 * such control — pretending otherwise would be a lie about behavior.
 */
export function supportsEffortControl(option: PickerOption): boolean {
  if (option.class !== "api" && option.class !== "local") return false;
  const id = (option.model ?? "").trim();
  return !!id && modelTags(id).some((tag) => tag.id === "reasoning");
}

/**
 * Honest switch-warning body for moving between provider classes. Only
 * present facts are shown; unknowns are called unknown. No pricing or quota
 * is ever invented.
 */
export function switchWarningText(from: PickerOption, to: PickerOption): string {
  const lines: string[] = [];
  lines.push(`Destination: ${to.label} — ${CLASS_LABEL[to.class]}.`);
  if (from.class !== to.class) {
    if (to.class === "web") {
      lines.push(
        "Your prompts would be sent through your logged-in browser session to that provider; the provider collects data independently under its own policies. Context capacity is not exposed by the browser UI and stays unknown.",
      );
    } else if (to.class === "api") {
      lines.push(
        "Your prompts would be sent to a hosted API provider using the key stored on this machine. Context capacity depends on the model you configured; anything you did not configure stays unknown.",
      );
    } else if (to.class === "local") {
      lines.push(
        "Your prompts would be processed by a local runtime on this machine and are not sent to a hosted provider.",
      );
    }
  }
  const effortTo = supportsEffortControl(to);
  const effortFrom = supportsEffortControl(from);
  if (effortFrom && !effortTo) {
    lines.push(
      "This destination exposes no reasoning-effort control Neelima can drive — the effort setting will be disabled here and will not change model behavior.",
    );
  }
  if (to.class === "web") {
    lines.push(
      "A browser subscription or plan label, if detected with your consent, is not API access, extra quota, or permission to bypass provider limits. Usage accounting may be unavailable.",
    );
  }
  lines.push("No silent fallback: if the destination is unavailable, Neelima asks you instead of switching quietly.");
  return lines.join(" ");
}
