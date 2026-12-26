// Capability tags for model ids returned by provider model lists.
//
// Providers usually return only an id (for example `meta/llama-3.2-11b-vision-instruct`
// or `deepseek-ai/deepseek-r1`). These tags are a light, explainable hint derived
// from well-known naming patterns — not a claim from the provider. The UI labels
// them as inferred and never hides the model id.
export interface ModelTag {
  id: "vision" | "reasoning" | "code" | "audio" | "fast";
  label: string;
}

const RULES: { id: ModelTag["id"]; label: string; pattern: RegExp }[] = [
  {
    id: "vision",
    label: "Vision",
    pattern:
      /vision|llava|pixtral|internvl|cogvlm|moondream|idefics|minicpm-v|paligemma|molmo|qwen[^/]*[-_]?vl|qwen[^/]*omni|gemma[-_ ]?3|gemini|gpt-4o|gpt-4\.1|gpt-4\.5|gpt-5|claude|llama-3\.2[^/]*vision|llama-4|mistral-small-3|mistral-medium-3|phi-3\.5-vision|phi-4-multimodal|deepseek-vl|cosmos-reason|nemotron[^/]*(?:vl|vision)|(?:^|[/_.-])(?:vl|omni)(?:$|[/_.-])/i,
  },
  {
    id: "reasoning",
    label: "Reasoning",
    pattern:
      /(?:^|[/_.-])(?:o1|o3|o4)(?:$|[/_.-])|deepseek-r1|(?:^|[/_.-])r1(?:$|[/_.-])|reason|thinking|qwq|magistral|skywork-o1|marco-o1/i,
  },
  {
    id: "code",
    label: "Code",
    pattern: /code|coder|codestral|starcoder|codegemma|codeqwen|devstral/i,
  },
  {
    id: "audio",
    label: "Audio",
    pattern: /audio|speech|whisper|tts|voice|(?:^|[/_.-])omni(?:$|[/_.-])/i,
  },
  {
    id: "fast",
    label: "Fast",
    pattern: /(?:^|[/_.-])(?:mini|nano|flash|lite|small|haiku|instant|turbo|tiny)(?:$|[/_.-])/i,
  },
];

/** Capability tags inferred from a model id, in a stable display order. */
export function modelTags(modelId: string): ModelTag[] {
  const id = (modelId ?? "").trim();
  if (!id) return [];
  return RULES.filter((rule) => rule.pattern.test(id)).map(({ id: tagId, label }) => ({ id: tagId, label }));
}
