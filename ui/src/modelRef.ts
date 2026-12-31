// Per-mode model selection helpers.
//
// Rust stores one ModelRef per mode (`providers.*.models: BTreeMap<String,
// ModelRef>` keyed "coding"/"study" in settings.rs). Older builds and server
// payloads still carry a single `model` string, so every read falls back to it
// and every write produces the per-mode shape the Rust core validates.
// Everything here is pure and side-effect free, matching the testability rules
// of studyChat.ts and previewCache.ts.

export interface ModelRef {
  slug: string;
  thinking?: string | null;
}

export type ModelMap = Record<string, ModelRef>;

export type ModelMapHost = {
  models?: ModelMap | null;
  model?: string | null;
} | null | undefined;

/** The slug a provider resolves to for `mode`: the mode's own selection first,
 *  then any configured mode (the Rust dispatch does the same fallback via
 *  `model_slug()`), then the legacy single-model field. "" means "no model
 *  chosen yet". */
export function modelSlug(host: ModelMapHost, mode?: "coding" | "study"): string {
  const models = host?.models;
  if (models && typeof models === "object") {
    const candidates = [
      mode ? models[mode]?.slug : undefined,
      models["coding"]?.slug,
      models["study"]?.slug,
    ];
    for (const candidate of candidates) {
      const slug = typeof candidate === "string" ? candidate.trim() : "";
      if (slug) return slug;
    }
  }
  const legacy = typeof host?.model === "string" ? host.model.trim() : "";
  return legacy;
}

/** Write one mode's slug into the per-mode map, preserving the other mode's
 *  selection and its thinking profile. An empty slug clears that mode only. */
export function withModeSlug(
  host: ModelMapHost,
  mode: "coding" | "study",
  slug: string,
): ModelMap {
  const models: ModelMap = {
    ...(host?.models && typeof host.models === "object" ? host.models : {}),
  };
  const trimmed = slug.trim();
  if (trimmed) {
    models[mode] = { slug: trimmed, thinking: models[mode]?.thinking ?? null };
  } else {
    delete models[mode];
  }
  return models;
}

/** Write one mode's thinking profile, preserving that mode's slug and the
 *  other mode entirely. Null clears the profile only. A mode with no model
 *  selected yet is left untouched — a profile without a model is meaningless. */
export function withModeThinking(
  host: ModelMapHost,
  mode: "coding" | "study",
  thinking: string | null,
): ModelMap {
  const models: ModelMap = {
    ...(host?.models && typeof host.models === "object" ? host.models : {}),
  };
  const current = models[mode];
  if (!current || !current.slug) return models;
  models[mode] = { slug: current.slug, thinking };
  return models;
}

/** One slug for both modes — used by single-input forms (new provider, the
 *  connection test draft) where no mode context exists yet. */
export function modelMapFromSlug(slug: string): ModelMap {
  const models: ModelMap = {};
  const trimmed = slug.trim();
  if (trimmed) {
    models["coding"] = { slug: trimmed, thinking: null };
    models["study"] = { slug: trimmed, thinking: null };
  }
  return models;
}
