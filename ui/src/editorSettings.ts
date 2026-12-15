// Editor-scoped preferences: defaults and normalization.
//
// These belong to the Files workspace (Editor Settings). Application Settings
// owns providers, permissions, appearance and everything global; nothing here
// duplicates a preference that lives there.
import type { EditorSettings } from "./types";

/** Offered font sizes. The backend accepts 10–22 so a hand-edited file is not
 *  silently reset, but the UI only offers usable steps. */
export const EDITOR_FONT_SIZES = [11, 12, 13, 14, 15, 16, 18] as const;

export const DEFAULT_EDITOR_SETTINGS: EditorSettings = {
  font_size: 13,
  word_wrap: false,
  line_numbers: true,
  explorer_open: true,
};

export function normalizeEditorSettings(input: Partial<EditorSettings> | null | undefined): EditorSettings {
  const size = Number(input?.font_size);
  return {
    font_size: Number.isFinite(size) ? Math.min(22, Math.max(10, Math.round(size))) : DEFAULT_EDITOR_SETTINGS.font_size,
    word_wrap: input?.word_wrap === true,
    line_numbers: input?.line_numbers !== false,
    explorer_open: input?.explorer_open !== false,
  };
}

export function editorSettingsEqual(a: EditorSettings, b: EditorSettings): boolean {
  return a.font_size === b.font_size
    && a.word_wrap === b.word_wrap
    && a.line_numbers === b.line_numbers
    && a.explorer_open === b.explorer_open;
}
