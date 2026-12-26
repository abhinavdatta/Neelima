// LOC-3 — frontend mirror of the Rust translation-settings validator.
//
// The Rust side (`translation.rs`) is authoritative: it validates on save and
// enforces consent/availability per request. This module exists so the
// Settings → Translation section presents the same mode set with the same
// normalization rules, and so tests can pin both without a DOM — the same
// split `aiLanguage.ts` uses for reply-language modes.

import type { TranslationSettings } from "../types";

export const TRANSLATION_ROUTING_MODES = [
  { id: "local_only", label: "Local only", hint: "Translate only through local runtimes (Ollama / LM Studio). Never falls back to a hosted provider, even if one is configured." },
  { id: "cloud_only", label: "Cloud only", hint: "Translate only through the selected hosted API provider. Requires explicit consent below; local runtimes are never used." },
  { id: "local_first", label: "Local first, cloud fallback", hint: "Try local runtimes first. A hosted provider is contacted as a fallback only when consent below is on." },
  { id: "cloud_first", label: "Cloud first, local fallback", hint: "Try the hosted provider first (consent required), falling back to local runtimes." },
  { id: "manual", label: "Manual provider", hint: "Always use the one provider selected below." },
] as const;

export type TranslationRoutingMode = (typeof TRANSLATION_ROUTING_MODES)[number]["id"];

export const DEFAULT_TRANSLATION_SETTINGS: TranslationSettings = {
  routing: "local_only",
  local_provider: null,
  local_model: null,
  cloud_provider_id: null,
  cloud_model: null,
  manual_provider: null,
  cloud_consent: false,
  cache_enabled: true,
  cache_max_entries: 200,
  timeout_secs: 90,
};

const ROUTING_IDS: readonly string[] = TRANSLATION_ROUTING_MODES.map((m) => m.id);

/** Mirror of the Rust validator: unknown routing values fall back to
 *  local-only, numbers are clamped into their documented bounds, unknown
 *  fields fall back to defaults so older saved profiles keep loading. */
export function normalizeTranslationSettings(
  value?: Partial<TranslationSettings> | null,
): TranslationSettings {
  const routing = (ROUTING_IDS.includes(String(value?.routing))
    ? value?.routing
    : DEFAULT_TRANSLATION_SETTINGS.routing) as TranslationRoutingMode;
  const local_provider =
    value?.local_provider === "ollama" || value?.local_provider === "lmstudio"
      ? value.local_provider
      : null;
  const cloud_consent = value?.cloud_consent === true;
  const cache_enabled = value?.cache_enabled !== false;
  const clampInt = (raw: unknown, min: number, max: number, fallback: number): number => {
    const n = typeof raw === "number" && Number.isFinite(raw) ? Math.round(raw) : NaN;
    if (Number.isNaN(n)) return fallback;
    return Math.min(max, Math.max(min, n));
  };
  return {
    routing,
    local_provider,
    local_model:
      typeof value?.local_model === "string" && value.local_model.length <= 200
        ? value.local_model
        : null,
    cloud_provider_id:
      typeof value?.cloud_provider_id === "string" && value.cloud_provider_id.length <= 64
        ? value.cloud_provider_id
        : null,
    cloud_model:
      typeof value?.cloud_model === "string" && value.cloud_model.length <= 200
        ? value.cloud_model
        : null,
    manual_provider:
      typeof value?.manual_provider === "string" &&
      /^(local:(ollama|lmstudio)|api:[A-Za-z0-9_-]{1,64})$/.test(value.manual_provider)
        ? value.manual_provider
        : null,
    cloud_consent,
    cache_enabled,
    cache_max_entries: clampInt(value?.cache_max_entries, 1, 1000, DEFAULT_TRANSLATION_SETTINGS.cache_max_entries),
    timeout_secs: clampInt(value?.timeout_secs, 5, 300, DEFAULT_TRANSLATION_SETTINGS.timeout_secs),
  };
}

/** True when the selected routing can contact a hosted provider at all. The
 *  hard enforcement lives in Rust (per request); this drives the Settings
 *  hint so the user sees the consent requirement before saving. */
export function cloudRoutingSelected(routing: TranslationRoutingMode): boolean {
  return routing === "cloud_only" || routing === "cloud_first";
}
