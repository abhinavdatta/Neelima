# Neelima official website

Static site. No backend, no build step, no cookies, no analytics.

## Files
- `index.html` — home: header, What is Neelima, capabilities, screenshots (lightbox), Get Neelima (download + GitHub), FAQ, What's New, footer.
- `privacy.html`, `terms.html`, `licenses.html` — generated from `docs/legal/PRIVACY.md`, `TERMS.md`, `THIRD-PARTY.md`.
- `sitemap.html` (human sitemap), `sitemap.xml` (XML sitemap), `robots.txt`, `404.html`.
- `styles.css`, `site.js`, `fonts/` (Inter, Space Grotesk, JetBrains Mono from the app), `assets/screenshots/` (real app screenshots from `docs/screenshots/`), `assets/mark.svg`.

## Run locally
```
python3 -m http.server 8765 --bind 127.0.0.1 --directory neelima-website
```
Open http://127.0.0.1:8765/index.html.

## Deploy (GitHub Pages)
1. Publish the contents of `neelima-website/` at the project site path: https://abhinavdatta.github.io/Neelima/ (for example, push this folder to a `gh-pages` branch, or copy it to a Pages source folder).
2. Keep `.nojekyll` (already included).
3. If the site moves to another URL, update the base URL in `sitemap.xml`, `robots.txt`, the `canonical` / `og:url` tags of each HTML page, and the absolute links in `404.html`.

## Notes
- First-visit legal notice and cookie notice are informational. Dismissal is stored in `localStorage` under `neelima.legal-notice.dismissed` and `neelima.cookie-notice.dismissed`.
- Screenshots and the logo come from the repository (`docs/screenshots/`, brand mark rules in `docs/design-system/ICONOGRAPHY_AND_ASSETS.md`).
- Download button points to https://github.com/abhinavdatta/Neelima/releases/latest. GitHub button points to https://github.com/abhinavdatta/Neelima.
- The legal documents are draft (`1.0-draft.2`) and say so on their pages.
