# Neelima UI Theme Reference

This is a standalone visual reference generated from the supplied `Neelima-source-current-2026-12-02.zip`.

## Files
- `index.html` — Neelima-like desktop shell and reference screens.
- `css/reference.css` — Material You + Soft Aero, Material UI and Liquid Glass visual treatments.
- `js/reference.js` — theme/mode selectors, settings preview and navigation between Home and Task Manager.

## How to use
Open `index.html` in a modern desktop browser. No build step, server, package install or network access is required.

Use the top controls to switch:
- Material You + Soft Aero
- Material UI
- Liquid Glass
- Dark, Light and Pure Dark modes

Use the sidebar to switch between the Home workspace and Task Manager. Open Settings preview to see the Appearance layout.

## Source-informed structure
The reference follows the actual source architecture and class names found in the supplied archive:
- `ui/src/App.tsx`: `.window-shell`, `.main-panel`, `.content`
- `ui/src/components/Sidebar.tsx`: `.sidebar`, `.side-nav`, `.side-item`, `.project-item`, `.task-item`
- `ui/src/components/TitleBar.tsx`: `.titlebar`, `.titlebar-brand`, `.topbar-context`, `.topbar-right`
- `ui/src/components/Chat.tsx`: `.msg-block`, `.bubble-user`
- `ui/src/components/Composer.tsx`: `.composer-box`, `.capsule-chip`, `.capsule-provider`, `.send-btn`
- `ui/src/components/TaskManagerPane.tsx`: `.task-manager-page`, `.task-manager-header`, `.task-manager-summary`, `.task-manager-section`, `.task-manager-system-grid`
- `ui/src/components/StatusBar.tsx`: `.status-bar`
- `ui/src/themeStyle.ts` and `ui/src/themeStyles.css`: `data-style` theme names and design token direction.

The Task Manager mock data is illustrative only. This page does not connect to Neelima, Tauri, the filesystem, processes or real system metrics.

## Important
This is a visual implementation reference, not production-ready Neelima source code. The implementation agent should adapt the design to the actual Preact components and retain all existing behavior, permissions, security boundaries and accessibility requirements.
