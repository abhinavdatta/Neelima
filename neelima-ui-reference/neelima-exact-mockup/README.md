# Neelima exact-layout theme mockup

This is a standalone HTML/CSS/JS visual reference reconstructed from the supplied Neelima source ZIP (2026-12-02). It follows the actual shell structure and labels in `App.tsx`, `Sidebar.tsx`, `TitleBar.tsx`, `Chat.tsx`, `Composer.tsx`, `StatusBar.tsx`, and the Appearance > Themes section of `SettingsModal.tsx`.

## Open
Open `index.html` directly in a browser. No build step or server is required. Google Fonts is optional; the UI falls back to Segoe UI.

## Themes
- **Material You + Soft Aero** — tonal emerald surfaces, expressive shape language, softer elevation.
- **Material UI** — crisp blue-accented surfaces, tighter geometry, clearer component boundaries.
- **Liquid Glass** — translucent layered surfaces, blurred background, luminous borders and inset highlights.

Theme previews and use/save actions work. The mode attribute is set to dark by default; change `data-theme="dark"` on the `<html>` element to `light` to inspect light variants. The actual Neelima app's independent Mode selector is represented in the source layout; this mockup focuses on the Themes tab.

## Fidelity and limitations
The navigation, title bar, welcome area, composer, status bar, Settings shell, Appearance subtabs and theme card content are based on the supplied source. The mockup does not connect to Tauri, the task store, provider sessions, file operations, or real chat execution. Navigation and send interactions are visual demonstrations only. It is a visual handoff reference, not production application code.
