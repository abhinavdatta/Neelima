# Neelima official website

Static site. No backend, no build step, no cookies, no analytics.

This is the merged version of two site drafts: the base structure, release
facts and optimization pipeline of the assistant draft, plus the real
current-build screenshots, the app-window hero frame, the download facts
table, the licenses page and the GitHub Pages niceties from the owner's
draft. One source of truth: the repository and the published GitHub release.

## Files
- `index.html` — home: header, What is Neelima, capabilities, screenshots
  (lightbox), Get Neelima (download + GitHub), FAQ, What's New, footer.
- `privacy.html`, `terms.html` — site and application legal summaries.
- `licenses.html` — third-party services, bundled libraries and licences,
  adapted from `docs/legal/THIRD-PARTY.md` (version 1.0-draft.1).
- `sitemap.html` (human sitemap), `sitemap.xml` (XML sitemap), `robots.txt`,
  `404.html`, `.nojekyll` (GitHub Pages).
- `assets/css/site.css` — Verde design tokens (`--v-*`) from the app, light
  and dark; `assets/js/site.js` — dependency-free enhancements (mobile nav,
  FAQ accordion, lightbox, dismiss-pref notices, scroll reveals).
- `assets/fonts/` — Inter, Space Grotesk, JetBrains Mono (the app's three
  families, self-hosted).
- `assets/img/` — real application screenshots as WebP + JPEG pairs
  (hero loads eagerly; grid images lazy-load).
- `DELIVERY-REPORT.md` — build notes and the version comparison record.

## Run locally
```
python3 -m http.server 8765 --bind 127.0.0.1 --directory neelima-website
```
Open http://127.0.0.1:8765/index.html.

## Deploy (GitHub Pages)
1. Publish the contents of `neelima-website/` at
   https://abhinavdatta.github.io/Neelima/ (for example push this folder to
   a `gh-pages` branch, or copy it into a Pages source folder).
2. Keep `.nojekyll` (already included).
3. If the site moves to another URL, update the base URL in `sitemap.xml`,
   `robots.txt`, the `canonical` / `og:url` tags of each HTML page, and the
   absolute links in `404.html`.

## Facts kept verifiable
- The Download button links to the real published release asset
  `Neelima_1.0.0_x64-setup.exe` (about 5.5 MB, 19 December 2026) on GitHub
  Releases; the "All releases" link goes to the Releases page.
- The What's New section separates the published release (v1.0.0) from the
  repository changelog versions (v2.11.x) that are not yet published as
  installer releases, and says so.
- All screenshots are real captures of the current application build; none
  are mockups or stock images.
- Legal pages are drafts and say so; the repository documents are
  authoritative.
