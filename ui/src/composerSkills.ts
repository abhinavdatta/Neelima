// 3S-3: composer skill selection, kept pure so the ordering, cap and slash
// parsing rules are testable without mounting the composer.
//
// Two selections coexist and must never mutate each other:
//   - persistent checkboxes (the Skills popover), kept for the mounted composer
//   - prompt-only chips added through the "/" picker, cleared after a send
// The outgoing selection is the ordered union of both, deduplicated by key.
import type { Skill } from "./skills";

/** Mirrors the Rust boundary: `skills::task_context` rejects more than 8. */
export const MAX_TASK_SKILLS = 8;

export function skillKey(skill: Pick<Skill, "location" | "id">): string {
  return `${skill.location}:${skill.id}`;
}

/** Ordered union: checkboxes first, then chips; first occurrence wins. */
export function mergeSkillSelection(persistent: string[], prompt: string[]): string[] {
  const out: string[] = [];
  for (const key of [...persistent, ...prompt]) {
    if (key && !out.includes(key)) out.push(key);
  }
  return out;
}

export interface SlashToken {
  /** Index of the "/" character in the draft. */
  start: number;
  /** Caret position the query ends at. */
  end: number;
  query: string;
}

/**
 * Find an active "/" skill query ending at the caret.
 *
 * Only a "/" at the start of the draft or immediately after whitespace opens
 * the picker, so `src/app.ts`, `web:https://…` and ordinary words never
 * trigger it. A query containing "/" is treated as a path, not a skill name.
 */
export function slashTokenAt(text: string, caret: number): SlashToken | null {
  const upto = text.slice(0, Math.max(0, Math.min(caret, text.length)));
  const start = upto.lastIndexOf("/");
  if (start < 0) return null;
  if (start > 0 && !/\s/.test(text[start - 1])) return null;
  const query = upto.slice(start + 1);
  if (/[\s\n]/.test(query) || query.includes("/")) return null;
  return { start, end: start + 1 + query.length, query };
}

/**
 * Remove a selected slash token while keeping the rest of the draft intact.
 * At most one separating space is collapsed so `Please /rev more` becomes
 * `Please more`, not `Please  more`; the caret lands where the token was.
 */
export function removeSlashToken(text: string, token: Pick<SlashToken, "start" | "end">): { text: string; caret: number } {
  const before = text.slice(0, token.start);
  let after = text.slice(token.end);
  if (/\s$/.test(before) && /^\s/.test(after)) after = after.replace(/^\s+/, "");
  return { text: before + after, caret: token.start };
}

/** Enabled skills matching the query by name or id, in library order. */
export function filterSkills(skills: Skill[], query: string): Skill[] {
  const needle = query.trim().toLowerCase();
  return skills.filter((skill) => skill.enabled &&
    (!needle || `${skill.name} ${skill.id}`.toLowerCase().includes(needle)));
}
