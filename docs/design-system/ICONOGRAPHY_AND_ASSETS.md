# Neelima Iconography and Assets — ICONOGRAPHY_AND_ASSETS.md

**Status:** Verified audit of the current icon system, brand marks and assets, with proposed
rules for future assets clearly marked.

---

## 1. Icon system (Verified)

- **Implementation:** one inline SVG component, `ui/src/components/Icon.tsx`, exporting
  `Icon` and the `IconName` union (49 named icons). No icon library is installed in
  `ui/package.json`; all icons are hand-authored paths inside the bundle. Do not add an icon
  dependency for new UI unless a reviewed change replaces the whole set.
- **Grid and style:** every icon renders on a `24 × 24` viewBox with
  `fill="none"`, `stroke="currentColor"`, `stroke-width="1.7"`,
  `stroke-linecap="round"`, `stroke-linejoin="round"`, `aria-hidden="true"`,
  `focusable="false"`. The geometry follows Lucide-style line icons (the comment in the file
  names "Lucide geometry on the shared 24 grid"). Two exceptions are documented in the file:
  `history` is a filled Material-style glyph scaled to the grid, and `shield` is a custom
  symmetric 24-grid person-with-shield glyph.
- **Sizes in use:** default 20px; 16px in IconButton; 14px in menu items; 15px in window
  controls; 19px in rail buttons; 12–13px inside chips; 11px in toast icon badges; 20px in
  empty states; 30px app-bar tile is a text mark, not an icon.
- **Colour:** always `currentColor`; inherits text tone. Icons never carry their own fill
  colour.
- **Alignment:** centre in a square grid; icons sit inside buttons with explicit gap (5–10px)
  and never carry their own margin. Use `display: grid; place-items: center` containers for
  icon buttons.
- **Naming:** kebab-case names (`arrow-up-right`, `git-branch`, `panel-left-close`,
  `pin-off`, `chat`). New names must be added to `IconName` and `paths` together.

### Available icon names (Verified)

`add`, `search`, `spark`, `grid`, `history`, `settings`, `close`, `folder`, `more`,
`chevron`, `terminal`, `minimize`, `maximize`, `restore`, `arrow-up-right`, `code`, `layers`,
`send`, `move`, `refresh`, `chevron-left`, `chevron-right`, `arrow-left`, `clock`, `check`,
`alert`, `mail`, `compass`, `info`, `file`, `shield`, `activity`, `undo`, `redo`, `wrap`,
`save`, `edit`, `copy`, `menu`, `lock`, `play`, `files`, `git-branch`, `blocks`,
`panel-left-close`, `panel-left-open`, `pin`, `pin-off`, `chat`,
`chevron-up`, `chevron-down`, `paperclip`, `minus`, `download`, `keyboard`,
`image`, `camera`, `scissors`, `pen`, `circle`, `rectangle`, `eraser`,
`highlighter`, `text`, `arrow`, `cpu`, `drive`, `list`, `globe`, `pause`, `book`.

**Verified v4.8.0 additions:** `cpu`, `drive`, `list`, `globe` and `pause`
were added for the Task Manager remake section tabs and sampler controls, and
`book` for the Study Mode interface setting; all six follow the shared 24
grid / 1.7 stroke contract.

### Icon rules for new UI

1. Use the existing `Icon` component; pick an existing name before adding a glyph.
2. Keep the 24 grid, 1.7 stroke, round caps/joins and `currentColor`.
3. Do not use emoji as interface icons. **Inconsistency:** `ui/src/rich/RichMessage.tsx`
   uses "🖼" for the remote-image card; the remote-image card should use an icon name when
   that surface is integrated.
4. Emoji are allowed only for cosmetic easter eggs (`ui/src/easterEggs.ts`), never for
   meaning or controls.
5. Icons inside controls are decorative (`aria-hidden`) and the control carries the
   accessible name. Standalone icons that carry meaning need an accessible label or adjacent
   text.
6. Do not use a second stroke weight inside the same control group.

---

## 2. Brand mark, wordmark and logo usage (Verified)

The product does not ship a standalone logo file; the brand mark is drawn in HTML/CSS:

- **Mark:** a small rounded square tile with the letter **N** in Space Grotesk 700 on an
  emerald fill (`--v-accent-fill`) with `--v-accent-ink` text and an emerald glow
  (`--v-shadow-em`).
  - Titlebar mark (`.titlebar-mark`): 24 × 24 px, radius 7 px, 12.5 px letter.
  - Rail logo mark (`.rail-logo-mark`): 26 × 26 px, radius 8 px, 13 px letter.
  - Mobile Study app-bar mark: 30 × 30 px, radius 10 px, 13 px letter.
  - Study scope mark (`.study-scope-mark`): 22 × 22 px, radius 7 px, 11 px letter.
  - Splash brand mark: 38 × 38 px container, radius 12 px, with a 12 px rotated accent
    square (`border-radius: 4px 8px 4px 8px`, `rotate(-12deg)`) instead of a letter.
- **Wordmark:** "Neelima" in Space Grotesk 600, 13.5 px, `letter-spacing: -.01em`, titlebar
  ink colour, directly right of the mark with a 9 px gap.
- **Clear space / minimum size:** keep at least the mark's corner radius (7–8 px) clear; do
  not render the mark below 22 px or above 38 px in UI chrome. Do not stretch, add extra
  outlines, or place the mark on a saturated non-theme background.
- **Palette behaviour:** the mark follows the active palette/accent (`--v-accent-fill`), so
  Refreshed Colors recolor it to the selected accent role. Announcement/marketing assets
  should use the default emerald (`#0a8450` fill on light, `#22c07d` on dark; ink `#ffffff` /
  `#06120c`) or the approved icon asset.

### Asset audit: application icon (**Inconsistency**)

- `src-tauri/icons/icon-source.png` (and derived `icon.png`, `icon.ico`, `32x32.png`,
  `128x128.png`, `Square*Logo.png`, `StoreLogo.png`, `icon.icns`) is a **blue gradient
  rounded square with a white "N"** — not the emerald brand tile used throughout the app.
- The icon is referenced by `bundle.icon` in `src-tauri/tauri.conf.json`
  (`icons/icon.ico`, `icons/icon.png`, `icons/32x32.png`, `icons/128x128.png`) and is
  therefore the icon users see on the executable, taskbar, shortcuts and (by default) the
  NSIS installer/uninstaller.
- This is the single largest brand mismatch found in the audit. Updating the app icon is a
  product/brand decision with distribution impact (taskbar, shortcuts, file associations,
  installer, signed binaries); it is **proposed** here, not done in this pass.
- **Stage 5A (2026-12-17, implemented):** the NSIS installer and uninstaller now use a
  separate `src-tauri/icons/installer.ico` (emerald "N" tile, 7 sizes from 16 to 256 px)
  configured by `bundle.windows.nsis.installerIcon` and `uninstallerIcon`. The blue app icon
  files and `bundle.icon` are unchanged; the brand mismatch above stays an open proposed
  decision. See `INSTALLER_DESIGN.md` Stage 5A.

---

## 3. Other visual assets (Verified)

- **Fonts:** `ui/public/fonts/inter-latin.woff2`, `space-grotesk-latin.woff2`,
  `jetbrains-mono-latin.woff2` are declared in `ui/src/fonts.css` and bundled locally
  because CSP allows `font-src 'self'` and the product makes no network requests.
  `plus-jakarta-sans-latin.woff2` and `plus-jakarta-sans-latin-ext.woff2` are present but
  undeclared; treat them as unused legacy assets and do not reference them without review.
- **Aurora:** pure CSS radial gradients (`ui/src/aurora.css`), no bitmap artwork. The Flower
  aurora style is built from DOM petal layers (`AuroraFlower.tsx`), not an image.
- **Splash:** `ui/splash.html` + `ui/src/splash.css`; CSS mark and CSS progress bar, 440×300
  non-resizable frameless window; supports light/dark/pure-dark via `data-theme`.
- **Architecture/adapter assets:** `src-tauri/assets/adapter-*.json` are runtime data, not
  visual assets.
- **Screenshots:** `docs/screenshots/` holds historical capture sets grouped by version/date
  (`README.md` indexes the latest sets). They are references, not shipped assets.
- **Reference mockups:** `docs/references/neelima-ui-reference/` holds a standalone static
  reference of the Verde UI; it is documentation only and is not imported by the app.

---

## 4. Image treatment (Verified / Proposed)

- **Verified:** document content images (Study images, DOCX/PPTX media, pasted images in the
  composer and chat) are rendered as content, not decoration: max-width 100%, height auto,
  small radius (4–8 px), lazy/async decoding where supported, click-to-open lightbox in the
  rich foundation. Remote images are blocked by CSP and shown as link cards.
- **Verified:** no stock photography, no decorative hero illustrations, no background
  bitmaps in the active app (Aurora is CSS).
- **Proposed:** keep illustrations out unless they explain a real state; never add stock
  art, mascots or decorative gradients to fill space.

---

## 5. Asset naming and format conventions

- Source-controlled icons use `kebab-case`: `arrow-up-right`, `panel-left-close`.
  CSS tokens use `--v-*` (Verde), `--motion-*` (motion), `--ds-*` (shared contract).
- Bitmap assets: lowercase kebab-case with a size suffix when needed
  (`icon-16.png`, `installer-sidebar.bmp`); Tauri icon files keep the Tauri-required names
  (`icon.ico`, `icon.png`, `32x32.png`, `Square*Logo.png`).
- Installer bitmaps must be **BMP**, 24-bit, no alpha: header 150 × 57 px, sidebar
  164 × 314 px (Tauri NSIS defaults documented at v2.tauri.app). Icons are multi-size `.ico`.
- Installer assets belong under `src-tauri/installer/` and must be referenced from
  `src-tauri/tauri.conf.json` with paths relative to `src-tauri/`. Do not scatter installer
  assets into `ui/public/`. **Stage 5A (implemented):** `src-tauri/installer/sidebar.bmp`
  (164 × 314, 24-bit), `src-tauri/installer/header.bmp` (150 × 57, 24-bit),
  `src-tauri/installer/installer.nsi`, and generated draft legal pages in
  `src-tauri/installer/legal/` (regenerate with `npm run installer:legal`, check with
  `npm run installer:legal:check`).
- Do not replace or delete existing brand assets without a reviewed change. In particular,
  the current blue app icon files are still referenced by the bundle configuration.
- New SVG assets should be written as clean, hand-authored paths on the 24 grid (UI icons)
  or as simple geometric brand shapes, with no scripts, embedded raster images, external
  references or text-as-paths unless unavoidable.

---

## 6. Source-of-truth files

- `ui/src/components/Icon.tsx`
- `ui/src/components/AuroraFlower.tsx`
- `ui/src/components/TitleBar.tsx` (titlebar mark + wordmark)
- `ui/src/components/Sidebar.tsx` (rail mark)
- `ui/splash.html`, `ui/src/splash.css`
- `src-tauri/icons/` (current blue app icon set, `icon-source.png` and the separate
  `installer.ico`)
- `src-tauri/tauri.conf.json` (`bundle.icon` and `bundle.windows.nsis`)
- `src-tauri/installer/` (`sidebar.bmp`, `header.bmp`, `installer.nsi`, `legal/`)
- `scripts/generate-installer-legal.mjs` (renders `docs/legal/*.md` for the installer)
- `ui/src/fonts.css`, `ui/public/fonts/`
- `ui/src/fonts.css`, `ui/public/fonts/`
