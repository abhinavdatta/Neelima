// Plain-text (TXT / JSON) paragraph splitting for the Study reader.
//
// Paragraphs are separated by one or more blank lines. Single newlines inside a
// paragraph stay in the paragraph text and are shown with `white-space: pre-wrap`.
// The reader shows the first `PLAIN_TEXT_PARAGRAPH_LIMIT` paragraphs and tells
// the reader when more exist instead of cutting the file silently.

export const PLAIN_TEXT_PARAGRAPH_LIMIT = 5000;
/** Paragraphs drawn at once before the reader loads the next chunk. */
export const PLAIN_TEXT_PAGE_INITIAL = 300;
export const PLAIN_TEXT_PAGE_CHUNK = 300;

export interface PlainTextParts {
  paragraphs: string[];
  /** Total paragraph count in the source text, including those over the cap. */
  total: number;
  /** True when the source has more paragraphs than the cap. */
  truncated: boolean;
}

export function splitPlainText(text: string, limit = PLAIN_TEXT_PARAGRAPH_LIMIT): PlainTextParts {
  const parts = text.split(/\n{2,}/);
  const total = parts.length;
  const paragraphs = total > limit ? parts.slice(0, limit) : parts;
  return { paragraphs, total, truncated: total > limit };
}

export function plainTextTruncationNotice(shown: number, total: number): string {
  return `Showing the first ${shown} of ${total} paragraphs — open the file in Coding Mode for the full content.`;
}
