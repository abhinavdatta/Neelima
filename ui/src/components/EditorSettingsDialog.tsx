// Editor Settings — the Files workspace's own settings surface.
//
// Deliberately NOT Application Settings. The rail's gear opens this; the main
// rail's gear still opens the application-wide dialog (providers, permissions,
// appearance, integrations). Editor preferences are persisted through the same
// settings command so a restart keeps them, but they are a separate scope and
// are labelled as such.
import { useEffect, useState } from "preact/hooks";
import { setState, toast, useStore } from "../store";
import { cmd } from "../tauri";
import { Icon } from "./Icon";
import { Dialog } from "./ui";
import type { EditorSettings, Settings } from "../types";
import {
  DEFAULT_EDITOR_SETTINGS, EDITOR_FONT_SIZES, editorSettingsEqual, normalizeEditorSettings,
} from "../editorSettings";

export function EditorSettingsDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const s = useStore();
  const saved = normalizeEditorSettings(s.settings?.editor);
  const [draft, setDraft] = useState<EditorSettings>(saved);
  const [saving, setSaving] = useState(false);

  // Re-seed from the saved settings every time the dialog opens, so a cancel
  // really cancels instead of leaving a half-edited draft behind.
  useEffect(() => {
    if (open) setDraft(normalizeEditorSettings(s.settings?.editor));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const dirty = !editorSettingsEqual(draft, saved);
  const patch = (next: Partial<EditorSettings>) => setDraft((current) => ({ ...current, ...next }));

  const save = async () => {
    if (saving || !s.settings) return;
    setSaving(true);
    try {
      const next: Settings = { ...s.settings, editor: normalizeEditorSettings(draft) };
      const written = await cmd.settingsSet(next);
      setState({ settings: written });
      toast("success", "Editor settings saved.");
      onClose();
    } catch (error) {
      toast("error", `Editor settings were not saved: ${String(error)}`);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog
      open={open}
      title="Editor Settings"
      ariaLabel="Editor Settings"
      class="editor-settings"
      onClose={onClose}
      footer={<>
        <span class="editor-settings-scope-note">Files workspace only</span>
        <button type="button" class="btn-quiet" onClick={() => setDraft(DEFAULT_EDITOR_SETTINGS)}>Restore defaults</button>
        <button type="button" class="btn-quiet" onClick={onClose}>Cancel</button>
        <button type="button" class="btn-ok" disabled={!dirty || saving} onClick={() => void save()}>{saving ? "Saving…" : "Save editor settings"}</button>
      </>}
    >
      <p class="editor-settings-intro">
        Preferences for the Files workspace: the editor, its Explorer and this panel.
        Application-wide settings — account, AI providers, integrations and appearance — stay in
        <b> Settings</b> on the main rail.
      </p>

      <section class="editor-settings-group" aria-labelledby="editor-settings-code">
        <h3 id="editor-settings-code"><Icon name="code" size={15} /> Code editor</h3>
        <div class="editor-settings-row">
          <div class="editor-settings-copy">
            <b>Font size</b>
            <span>Applies to every open document.</span>
          </div>
          <div class="editor-settings-controls" role="group" aria-label="Editor font size">
            {EDITOR_FONT_SIZES.map((size) => (
              <button
                key={size}
                type="button"
                class={`editor-size-option${draft.font_size === size ? " active" : ""}`}
                aria-pressed={draft.font_size === size}
                title={`${size}px`}
                onClick={() => patch({ font_size: size })}
              >{size}</button>
            ))}
          </div>
        </div>
        <div class="editor-settings-row">
          <div class="editor-settings-copy">
            <b>Word wrap</b>
            <span>Soft-wrap long lines when a document opens.</span>
          </div>
          <button
            type="button"
            role="switch"
            class={`editor-switch${draft.word_wrap ? " on" : ""}`}
            aria-checked={draft.word_wrap}
            aria-label="Word wrap"
            onClick={() => patch({ word_wrap: !draft.word_wrap })}
          ><span aria-hidden="true" /></button>
        </div>
        <div class="editor-settings-row">
          <div class="editor-settings-copy">
            <b>Line numbers</b>
            <span>Show the gutter and its fold controls.</span>
          </div>
          <button
            type="button"
            role="switch"
            class={`editor-switch${draft.line_numbers ? " on" : ""}`}
            aria-checked={draft.line_numbers}
            aria-label="Line numbers"
            onClick={() => patch({ line_numbers: !draft.line_numbers })}
          ><span aria-hidden="true" /></button>
        </div>
      </section>

      <section class="editor-settings-group" aria-labelledby="editor-settings-explorer">
        <h3 id="editor-settings-explorer"><Icon name="files" size={15} /> Explorer</h3>
        <div class="editor-settings-row">
          <div class="editor-settings-copy">
            <b>Explorer panel open</b>
            <span>The activity rail stays visible either way; this is the panel's default state.</span>
          </div>
          <button
            type="button"
            role="switch"
            class={`editor-switch${draft.explorer_open ? " on" : ""}`}
            aria-checked={draft.explorer_open}
            aria-label="Explorer panel open by default"
            onClick={() => patch({ explorer_open: !draft.explorer_open })}
          ><span aria-hidden="true" /></button>
        </div>
        <div class="editor-settings-row">
          <div class="editor-settings-copy">
            <b>Panel width</b>
            <span>Drag the splitter in the Files workspace to change it.</span>
          </div>
          <span class="editor-settings-value">{Math.round(Number(s.settings?.explorer_width) || 272)} px</span>
        </div>
      </section>

      <p class="editor-settings-note">
        Unsaved drafts are still reviewed before they are written. These preferences never change how a save is
        confirmed, and they are stored with your other Neelima settings.
      </p>
    </Dialog>
  );
}

export default EditorSettingsDialog;
