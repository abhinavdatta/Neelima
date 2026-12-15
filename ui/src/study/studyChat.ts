/** Study chat helpers: which providers Study may use and how earlier turns are
 *  passed to the Rust Study request path. Pure functions only, so the rules
 *  are testable without a window. */

export interface StudyProviderOption {
  /** "api:<id>" for a hosted API provider, "ollama" or "lmstudio" for a local model. */
  id: string;
  /** Provider name shown in the picker. */
  label: string;
  /** Model the provider is configured with. */
  model: string;
}

export interface StudyTurn {
  role: "user" | "assistant";
  content: string;
}

/** Web provider sessions and the manual relay are not offered in Study Mode:
 *  the Rust path refuses them until a Study web flow is designed. Only API
 *  providers with a saved key and a chosen model, and configured local models,
 *  can answer. */
export function studyProviderOptions(list: any): StudyProviderOption[] {
  const options: StudyProviderOption[] = [];
  for (const api of Array.isArray(list?.api) ? list.api : []) {
    if (!api || typeof api.id !== "string" || api.has_key !== true) continue;
    const model = typeof api.model === "string" ? api.model.trim() : "";
    if (!model) continue;
    const name = typeof api.name === "string" && api.name.trim() ? api.name.trim() : "API provider";
    options.push({ id: `api:${api.id}`, label: name, model });
  }
  for (const kind of ["ollama", "lmstudio"] as const) {
    const cfg = list?.[kind];
    const model = typeof cfg?.model === "string" ? cfg.model.trim() : "";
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
