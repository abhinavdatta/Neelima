// Translation engine architecture — shared contracts (localization Phase 1).
//
// Phase 1 establishes the INTERFACES and the routing policy; the actual
// cloud/local translation adapters arrive in Phase 3. Nothing here performs
// network or model calls — that is deliberate, so the contracts can be
// tested and the routing rules frozen before any backend exists.
//
// Rules frozen by the owner's spec:
// - Cloud and local are interchangeable backend CATEGORIES behind one
//   interface. Cloud adapters reuse Neelima's existing provider
//   infrastructure in Phase 3; no API keys are hard-coded and no separate
//   credential storage is introduced.
// - Local adapters use configured local inference (e.g. Ollama). Models are
//   never bundled with the installer and never downloaded automatically.
// - Routing preference is explicit: local_first, cloud_first, local_only,
//   cloud_only. A local-only preference MUST NEVER fall back to a cloud
//   backend — silently overriding it is forbidden.
// - Privacy: nothing is uploaded to any translation provider without the
//   user's explicit configuration; conversation content is never sent to a
//   backend the user did not choose.

export type TranslationBackendKind = "cloud" | "local";
export type RoutingPreference = "local_first" | "cloud_first" | "local_only" | "cloud_only";

export interface TranslationRequest {
  /** Text to translate. Code blocks and structured content are protected by
   * the extraction contract documented in NEELIMA_LOCALIZATION_PHASE1.md. */
  text: string;
  /** Source locale; omit to let the backend detect. */
  sourceLocale?: string;
  /** Target BCP-47 locale. */
  targetLocale: string;
}

export interface TranslationResult {
  text: string;
  /** The backend that produced this translation. */
  backendId: string;
  kind: TranslationBackendKind;
  /** Locale the result is claimed to be in. */
  targetLocale: string;
}

/** The single contract every Phase 3 backend implements. */
export interface TranslationBackend {
  id: string;
  kind: TranslationBackendKind;
  label: string;
  /** Availability is checked before routing (connectivity, configured
   * provider, loaded model). Never assumed. */
  available(): Promise<boolean>;
  translate(request: TranslationRequest): Promise<TranslationResult>;
}

/** Pure routing: order the candidate backends for a routing preference.
 * Cloud backends sort before local for cloud_first, local before cloud for
 * local_first; local_only and cloud_only filter to exactly one category. */
export function orderBackends<T extends { kind: TranslationBackendKind }>(
  backends: T[],
  preference: RoutingPreference,
): T[] {
  const cloud = backends.filter((backend) => backend.kind === "cloud");
  const local = backends.filter((backend) => backend.kind === "local");
  switch (preference) {
    case "cloud_only":
      return cloud;
    case "local_only":
      return local;
    case "cloud_first":
      return [...cloud, ...local];
    case "local_first":
    default:
      return [...local, ...cloud];
  }
}

/** The explicit consent guard: local_only and cloud_only reject a backend of
 * the wrong category outright. Mixed preferences allow both categories in
 * their preferred order. */
export function routingAllows(preference: RoutingPreference, kind: TranslationBackendKind): boolean {
  if (preference === "local_only") return kind === "local";
  if (preference === "cloud_only") return kind === "cloud";
  return true;
}

/** Walk the ordered candidates and return the first AVAILABLE one the
 * routing preference allows. Returns null when no backend is usable — the
 * caller must surface an honest "translation unavailable" state, never a
 * silent fallback. */
export async function pickBackend(
  backends: TranslationBackend[],
  preference: RoutingPreference,
): Promise<TranslationBackend | null> {
  for (const backend of orderBackends(backends, preference)) {
    if (!routingAllows(preference, backend.kind)) continue;
    let usable = false;
    try {
      usable = await backend.available();
    } catch {
      usable = false;
    }
    if (usable) return backend;
  }
  return null;
}
