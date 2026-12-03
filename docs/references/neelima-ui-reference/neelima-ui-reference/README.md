# Neelima UI Reference (HTML / CSS / JavaScript)

Standalone browser reference for the approved Neelima Figma screens.

## Run
No build step or package installation is required. Extract the ZIP and open `index.html`.
For a local server, run `python -m http.server 8000` in this folder and open `http://localhost:8000`.

## Included Figma frames
- Startup 02 — Choose Your Workspace (`4:240`)
- Marketplace — Neelima UI Refresh (`1:122`)
- Browser (`3:37`)
- Files (`3:117`)
- Search (`3:197`)
- History (`3:275`)
- Workspaces (`3:374`)

Source: https://www.figma.com/design/QOlL6P1hlakEr7qyQuPly1

## Deliberate exclusions
- `Startup 01 — Splash and Loading` (`4:218`) was deleted at the user's request and is not recreated.
- The inspected Figma page has no dedicated Home/chat or Settings frame. Home points to Workspaces. Settings is a companion reference screen, not a frame reproduced from Figma.
- Sidebar is recreated as a shared navigation component and is not redesigned.

## Interaction boundaries
This is a static visual reference with lightweight navigation, search filtering, Settings navigation, a Providers section with separate Provider sessions and API Providers tabs, sample forms, modal notes and toasts. It does not connect to Tauri, Rust commands, local files, providers, GitHub, browser sessions, task history or workspace APIs. Backend actions are clearly marked as placeholders.

## Structure
`index.html`, `css/tokens.css`, `css/layout.css`, `css/components.css`, `js/app.js`, `js/interactions.js`.

Desktop-first 1440 × 900. Colors and dimensions were approximated from Figma screenshots/metadata; the inspected frame had no exposed variable definitions. Inter and DM Mono are loaded from Google Fonts with system fallbacks. Keep this project separate from Neelima's Preact/Tauri source tree.
