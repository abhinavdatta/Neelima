// Session-only previews for images the user pasted into a prompt. The backend
// transcript stores text only, so these images stay in this window and are
// attached to the matching user bubble by exact prompt text.
//
// The map is bounded: every pasted image is a data URL (up to the 15 MB
// attachment cap), so an unbounded prompt-keyed map would grow without limit
// over a long session. Keep the most recent prompts and evict the oldest.
const MAX_PROMPTS = 32;
const imagesByPrompt = new Map<string, string[]>();

export function rememberUserImages(prompt: string, images: string[]): void {
  if (!prompt || images.length === 0) return;
  if (imagesByPrompt.has(prompt)) imagesByPrompt.delete(prompt); // refresh recency
  imagesByPrompt.set(prompt, images.slice(0, 8));
  while (imagesByPrompt.size > MAX_PROMPTS) {
    const oldest = imagesByPrompt.keys().next().value;
    if (oldest === undefined) break;
    imagesByPrompt.delete(oldest);
  }
}

export function userImagesFor(prompt: string): string[] {
  return imagesByPrompt.get(prompt) ?? [];
}

export function clearUserImages(): void {
  imagesByPrompt.clear();
}
