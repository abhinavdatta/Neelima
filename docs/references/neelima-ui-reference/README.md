# Neelima UI design reference

This is the requested standalone HTML/CSS/JavaScript design project, rebuilt from the exact UI styling and layout in the supplied `Neelima-source-2026-11-25.zip`.

## Open
Open `index.html` in a desktop browser. No build or install step is required.

## Structure
- `index.html` — static UI markup using Neelima's existing component class names and page structure.
- `css/styles.css` — copied from `ui/src/styles.css` in the uploaded source.
- `css/verde.css` — copied from `ui/src/verde.css` in the uploaded source.
- `css/fonts.css` — local font declarations based on the uploaded source, with relative paths for this standalone project.
- `css/reference.css` — only small static-preview layout/wiring rules.
- `js/app.js` — Settings tab switching, Settings open/close, theme selection preview, and rail popover.
- `fonts/` — local font files copied from the uploaded source.

## Fidelity
The project uses Neelima's existing Verde design language and original source CSS. It does not introduce a new color palette, new visual language, glassmorphism treatment, new card system, or alternative navigation model. The rail, main panel, title bar, welcome view, composer, Settings dialog and API-provider rows follow the supplied source structure.

## Scope
This is a static design reference. Buttons demonstrate local navigation and tab behavior only. No Tauri commands, file operations, provider APIs, browser sessions, API credentials, or local model servers are connected. Sample names and values are illustrative. The original source archive and production UI have not been modified.
