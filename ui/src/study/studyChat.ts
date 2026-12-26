/** Study chat helpers: which providers Study may use and how earlier turns are
 *  passed to the Rust Study request path. Pure functions only, so the rules
 *  are testable without a window. */

export interface StudyProviderOption {
  /** "web:<id>" for a browser chat (ChatGPT, Claude, Gemini…), "api:<id>" for
   *  a hosted API provider, "ollama" or "lmstudio" for a local model. */
  id: string;
  /** Provider name shown in the picker. */
  label: string;
  /** Model the provider resolves to for Study, or "Browser chat". */
  model: string;
}

export interface StudyTurn {
  role: "user" | "assistant";
  content: string;
}

import { modelSlug } from "../modelRef";

/** True when a Study provider is a configured browser chat. */
export function isWebProvider(providerId: string): boolean {
  return providerId.startsWith("web:");
}

/** The browser profile id behind a "web:<id>" provider, or "" otherwise. */
export function webProfileIdOf(providerId: string): string {
  return isWebProvider(providerId) ? providerId.slice(4) : "";
}

/** Study answers can use hosted API providers, configured browser chats
 *  (ChatGPT, Claude, Gemini…) and local models. Browser chats are listed after
 *  API providers so an existing API choice stays the default. The manual
 *  relay is still not offered: Study has no surface to paste a reply into. */
export function studyProviderOptions(list: any): StudyProviderOption[] {
  const options: StudyProviderOption[] = [];
  for (const api of Array.isArray(list?.api) ? list.api : []) {
    if (!api || typeof api.id !== "string" || api.has_key !== true) continue;
    // Study resolves through the per-mode models map (Rust's dispatch falls
    // back the same way); the legacy `model` string is only a last resort.
    const model = modelSlug(api, "study");
    if (!model) continue;
    const name = typeof api.name === "string" && api.name.trim() ? api.name.trim() : "API provider";
    options.push({ id: `api:${api.id}`, label: name, model });
  }
  const adapters = Array.isArray(list?.adapters) ? list.adapters : [];
  for (const web of Array.isArray(list?.web) ? list.web : []) {
    if (!web || typeof web.id !== "string" || !web.id) continue;
    const adapter = adapters.find((item: any) => item && item.id === web.adapter_id);
    const raw = typeof web.name === "string" && web.name.trim()
      ? web.name.trim()
      : typeof adapter?.name === "string" && adapter.name.trim()
        ? adapter.name.trim()
        : "Browser chat";
    options.push({ id: `web:${web.id}`, label: raw, model: "Browser chat" });
  }
  for (const kind of ["ollama", "lmstudio"] as const) {
    const cfg = list?.[kind];
    const model = modelSlug(cfg, "study");
    if (!cfg || !model) continue;
    options.push({ id: kind, label: kind === "ollama" ? "Ollama" : "LM Studio", model });
  }
  return options;
}

/** Keep the current choice when it still exists; otherwise prefer the saved
 *  default API provider, then the first available option. */
export function defaultStudyProvider(options: StudyProviderOption[], current: string, apiDefault?: string | null): string {
  if (current && options.some((option) => option.id === current)) return current;
  const preferred = apiDefault ? `api:${apiDefault}` : "";
  if (preferred && options.some((option) => option.id === preferred)) return preferred;
  return options[0]?.id ?? "";
}

/** Earlier turns for the prompt: real, successful messages only. A failed
 *  answer and the empty state never travel to the model. */
export function studyTurns(messages: { role: "user" | "assistant"; text: string; failed?: boolean }[]): StudyTurn[] {
  return messages
    .filter((message) => !message.failed && message.text.trim().length > 0)
    .map((message) => ({ role: message.role, content: message.text }));
}
