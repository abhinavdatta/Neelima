// Session-only previews for images the user pasted into a prompt. The backend
// transcript stores text only, so these images stay in this window and are
// attached to the matching user bubble by exact prompt text.
const imagesByPrompt = new Map<string, string[]>();

export function rememberUserImages(prompt: string, images: string[]): void {
  if (!prompt || images.length === 0) return;
  imagesByPrompt.set(prompt, images.slice(0, 8));
}

export function userImagesFor(prompt: string): string[] {
  return imagesByPrompt.get(prompt) ?? [];
}

export function clearUserImages(): void {
  imagesByPrompt.clear();
}
