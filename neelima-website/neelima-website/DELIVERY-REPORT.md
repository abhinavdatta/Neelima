# DELIVERY REPORT — Neelima official website

Task 7-a. Static website produced at `/home/z/my-project/download/neelima-website/` from the
verified sources in `/home/z/my-project/work/neelima-2111-verify/` (read-only). Nothing
outside the site folder and the QA script folder was modified.

---

## 1. Website architecture

- Pure static HTML + CSS + vanilla JS. No frameworks, no build step, no CDN, no external
  requests of any kind. Fonts and images are self-hosted; the only network destinations the
  site ever points at are GitHub repository/release URLs.
- Layout: `index.html`, `privacy.html`, `terms.html`, `sitemap.html`, `404.html`,
  `sitemap.xml`, `robots.txt`, plus `assets/css/site.css`, `assets/js/site.js`,
  `assets/favicon.svg`, `assets/fonts/` (three woff2 files) and `assets/img/` (six
  screenshots as WebP + JPEG pairs).
- Shared header (sticky, compact) and shared footer are duplicated per page with
  page-correct relative links; JS (`assets/js/site.js`, one deferred file) powers the mobile
  dropdown nav, FAQ accordion, screenshot lightbox, dismiss-pref notices and the dynamic
  footer year. No other scripting.
- Every internal link is RELATIVE so the site works under the GitHub Pages project path
  `/Neelima/`, at a domain root, and in local file preview. External links use
  `target="_blank" rel="noopener noreferrer"`.
- `404.html` is intentionally self-contained (inline styles and a tiny inline script, no
  external assets) because GitHub Pages serves it at the requested deep URL where relative
  asset links would break. Its in-site links are relative ("./"), with a small path-fixup
  that walks back up to the project root on GitHub Pages; its only external links are
  absolute GitHub URLs.
- One h1 per page, semantic landmarks (`header/nav/main/section/footer`), skip-to-content
  link on every page except the deliberately minimal 404, `lang="en"` everywhere.

## 2. Pages and sections implemented

- `index.html` (488 lines), sections in the required order:
  A. sticky header: brand mark + wordmark, nav (Home, About Neelima, Capabilities,
     Screenshots, FAQ, Download), GitHub icon link, mobile hamburger dropdown
     (`aria-expanded`, Escape closes, focus moves into and back out of the menu);
  B. hero "Meet Neelima." with the exact required headline and supporting line, three
     short paragraphs (the problem, who it is for, what makes it different), one primary
     "Download for Windows" action with the real release asset URL, secondary "View on
     GitHub", fact chips, and the hero screenshot;
  C. "What can Neelima do?" — five capability cards with inline SVG icons (AI
     conversations; Coding; Study mode; AI provider flexibility; Agentic workflows gated
     by permission and approval controls);
  D. "Explore Neelima" — six real screenshots in a thumbnail grid with mono captions and
     an accessible lightbox (`role="dialog"`, `aria-modal`, Escape, Left/Right arrows,
     close button, backdrop click, focus trap + restore);
  E. "Get Neelima" — primary download card (v1.0.0 badge, 19 December 2026, Windows x64
     installer, about 5.5 MB, real asset URL, WebView2 install note, "All releases" link,
     source-build note with the exact README commands) beside the secondary GitHub
     open-source card (MIT, issues link); cards stack on mobile;
  F. FAQ — ten-question accordion (button + `aria-expanded`, native keyboard operation)
     with answers drawn strictly from the verified facts;
  G. "What's New" — v1.0.0, 19 December 2026, three bullets, links to the repository
     changelog and releases page, plus the honest note that older development history lives
     in the repository changelog;
  H. footer — Website / Resources / Legal link groups, brand mark, "MIT licensed",
     dynamic year, "Built by Abhinav Datta", and the license-inventory note.
- `privacy.html` — scope statement near the top as two cards ("This website" vs "The
  Neelima application"), website section (static pages, no analytics, two localStorage
  dismiss prefs, hosting-provider server logs), application summary (local storage, DPAPI
  encrypted keys, study data stays local, redacted diagnostics, the README traffic table
  quoted faithfully, user choices), honest draft-status note, links to the full policy in
  the repository.
- `terms.html` — same scope separation, website terms, faithful application summary (what
  Neelima is, MIT license, your responsibilities, providers are separate services including
  the embedded-web-interface risk, AI output, skills, permission modes, availability and
  warranty/liability, termination), honest draft-status note, links to the full document.
- `sitemap.html` — human-readable sitemap in four cards (pages, homepage anchors, GitHub
  links, assets) plus a pointer to `sitemap.xml`.
- `404.html` — friendly, same design language, self-contained (see section 1), links back
  to Home ("./" + depth fixup) and to the GitHub repository.
- `sitemap.xml` — five URLs under the canonical base with a top comment about regenerating
  it for a custom domain. `robots.txt` — allow-all plus the canonical Sitemap line.

## 3. Design documentation consulted

- `docs/design-system/DESIGN.md` (authoritative visual specification, v0.8.5) — source of
  the Verde "Emerald on porcelain" rules: one emerald accent, hairline structure, solid
  calm surfaces, the three-family type system, and the dark-theme token table
  (`--v-canvas #101613`, `--v-accent #22c07d`, and the rest listed in section 4).
- `docs/design-system/DESIGN_ENFORCEMENT.md` (v0.8.5) — its rules were applied where they
  generalize to a website: reuse the system before inventing anything (Rule 1), design
  tokens instead of ad-hoc values (Rule 2), one accent with semantic colour discipline
  (Rule 3), hairlines and solid surfaces, no glass, no heavy gradients, restrained depth
  (Rule 5), the three-family typography roles only (Rule 6), motion tokens with
  press scale 0.97, hover that never lifts, and mandatory `prefers-reduced-motion`
  suppression (Rule 7), and accessibility built in: visible 2 px accent focus outline with
  2 px offset, Escape-close for dialogs, focus trapping and restore, icon-only controls
  with accessible names (Rule 8).
- The app's own `--v-*` naming convention is used verbatim for the site tokens, and the
  spacing/density personality (dense where you work, generous where you decide) informs the
  section rhythm.

## 4. Existing design tokens and assets reused

- CSS custom properties named exactly like the app (dark values), in `assets/css/site.css`:
  `--v-canvas #101613`, `--v-surface #161d19`, `--v-surface-2 #1c2420`, `--v-rail #141a16`,
  `--v-ink #e9efe9`, `--v-ink-2 #d3ded6`, `--v-muted #98a79d`, `--v-faint #85958b`,
  `--v-line #26312b`, `--v-line-2 #33413a`, `--v-mint #172a20`, `--v-mint-line #2b4a39`,
  `--v-accent #22c07d`, `--v-accent-deep #35d495`, `--v-accent-ink #06120c`, `--v-ok #35d495`,
  `--v-warn #e5a13d`, `--v-danger #e08484`, `--v-shadow-lg 0 18px 44px -18px rgba(0,0,0,.65)`.
- Radii 8 px controls / 12 px cards / 16 px overlays; 1 px hairlines everywhere; solid
  opaque surfaces; no glass, no heavy gradients, restrained shadows.
- Motion: 160 ms colour/transform transitions with `cubic-bezier(0.22,1,0.36,1)`, 240 ms
  for panels and the lightbox, press scale 0.97 on buttons, hover brightness 1.06 with no
  card lift, everything suppressed under `prefers-reduced-motion: reduce`.
- Fonts (copied verbatim from `ui/public/fonts/`, variable woff2, self-hosted):
  `space-grotesk-latin.woff2` (wght 300-700) for headings and brand, `inter-latin.woff2`
  (wght 100-900) for body at a 16 px base and 1.6 line-height, `jetbrains-mono-latin.woff2`
  (wght 400-800) for eyebrows/labels/metadata (11-12 px, uppercase, 0.06-0.11em tracking).
  Plus Jakarta Sans is not referenced anywhere, matching the product.
- Brand mark: inline SVG rounded-square tile (#0d1512 outer, #22c07d inner) with a bold "N"
  letterform in #06120c; the same SVG is the favicon (`assets/favicon.svg`). Not restyled
  beyond the required description.
- Icons: minimal inline SVGs on a 24 grid, 1.7 stroke, round caps, `currentColor` (GitHub
  mark, download, menu, close, arrow-right, external-link, check/shield, chevron, plus
  section icons). No emojis anywhere.
- Screenshots: six REAL application screenshots (see section 5 and the QA table), each
  visually inspected (vision-model inspection plus deterministic pixel-palette analysis)
  and each with descriptive alt text, `width`/`height` and `loading="lazy"`.

## 5. Download and GitHub integration details

- Primary download button and the FAQ/release references point at the real published asset:
  `https://github.com/abhinavdatta/Neelima/releases/download/1.0.0/Neelima_1.0.0_x64-setup.exe`
  (tag 1.0.0, release name "RELEASE - V1.0.0", published 19 December 2026, Windows x64 NSIS
  installer, about 5.5 MB). No newer versions or other OS packages are invented anywhere;
  the honest platform note (Windows x64 today; mobile targets not generated) is stated on
  the homepage, in the FAQ and in the legal pages.
- Other GitHub links used: repository `https://github.com/abhinavdatta/Neelima`,
  releases `.../releases`, issues `.../issues`, changelog
  `.../blob/main/CHANGELOG.md`, README documentation `.../#readme`, full legal documents
  `.../blob/main/docs/legal/PRIVACY.md`, `.../TERMS.md`, `.../THIRD-PARTY.md`.
- The tauri bundle description text from `src-tauri/tauri.conf.json`
  ("Local-first agentic coding app" and the encrypted-key/no-telemetry long description)
  informed the homepage and FAQ wording; the source-build command list in the download card
  quotes the repository README (Node.js 20+, Rust stable; `npm install`, `npm run test:ui`,
  `npm --prefix ui run build`, `cargo check --workspace`, `npm exec --prefix ui tauri build`).

## 6. Legal and privacy notice implementation

- First-visit notice: small fixed bottom-left card (not a modal, does not block scrolling),
  one sentence pointing to the Privacy Policy and Terms with links plus an "Acknowledge"
  button. Dismissal is persisted in `localStorage` key `neelima-site-notice-v1`; it appears
  only when that key is absent, so it is a first-visit-only experience.
- The two legal pages separate "this website" from "the Neelima application" in an explicit
  scope block near the top, so website claims (static pages, no analytics, two localStorage
  dismiss prefs, hosting-provider server logs) are never mixed with application claims
  (local-first, DPAPI, traffic table). Both pages summarize the repository documents
  faithfully, clearly mark the repository documents as authoritative, and state the honest
  draft/pending-legal-review status rather than presenting the drafts as final.
- No statements that apply only to the app were copied onto the website and vice versa; the
  README traffic table is reproduced on the privacy page exactly as documented.

## 7. Cookie banner behavior

- Informational only: "This website does not use advertising, analytics or tracking cookies
  or scripts. Nothing here collects data about you." with a single "Got it" button,
  persisted in `localStorage` key `neelima-site-cookies-v1`. No consent theatre, no
  analytics, no third-party anything.
- Staggering: the first-visit notice appears after 500 ms; the cookie note appears after
  1400 ms and, while the first notice is still visible, is dynamically raised above it
  (offset computed from the notice height) so the two never overlap; dismissing either
  re-computes the layout. If localStorage is unavailable, the notices simply reappear next
  visit (the try/catch paths in `site.js`).

## 8. Build and testing results (honest)

Ran, in this sandbox:
- `python3 /home/z/my-project/scripts/check_neelima_site.py` (written for this task) —
  63 checks, 0 failures: html.parser parses all five pages without errors; exactly one h1
  per page; all 205 href/src/srcset references resolve to existing files and anchors
  (57 external, all github.com/canonical, all `<a>` external links carry
  `target`/`rel`); sitemap.xml parses with `xml.etree`, has 5 URLs, all under the canonical
  base, each mapping to a local file, regeneration comment present; robots.txt policy and
  Sitemap line verified; 404.html uses only relative or absolute-external links and its
  home link is "./"; no emoji/symbol characters in any text file; no external asset
  references (fonts/scripts/images all local); CSS braces balanced; `node --check` on
  `site.js` passes; fonts folder contains exactly the three required woff2 files.
- Image optimization (PIL, max width 1280, WebP quality 78, JPEG fallback quality 82):

| slug | original PNG | webp | jpg | saved |
|---|---|---|---|---|
| coding-home | 60.7 KB | 18.7 KB | 37.9 KB | 69.2% |
| coding-files | 106.9 KB | 19.9 KB | 44.6 KB | 81.4% |
| coding-editor-settings | 136.8 KB | 18.1 KB | 39.1 KB | 86.8% |
| coding-task-manager | 181.1 KB | 43.9 KB | 80.4 KB | 75.8% |
| study-library | 155.7 KB | 37.4 KB | 70.0 KB | 76.0% |
| study-reader | 177.5 KB | 49.5 KB | 85.2 KB | 72.1% |
| TOTAL | 818.5 KB | 187.4 KB | 357.1 KB | 77.1% |

- Total site size: 757.9 KB (0.74 MB), of which fonts 99.6 KB and images 544.5 KB
  (WebP + JPEG pairs).
- Not run, and not claimed: no browser was available in this environment, so console
  behaviour, real rendering, touch interaction, lightbox focus behaviour on screen, and
  visual layout at 380/620/980 px are owner-side checks. The link checker is static analysis,
  not a crawl of the live GitHub links (URLs were taken from the verified release facts and
  repository paths, not fetched).

## 9. Deployment instructions

GitHub Pages project site (the URLs in `sitemap.xml`, `robots.txt`, canonical tags and og
metadata already assume this):
1. Put the contents of `download/neelima-website/` on the `main` branch under `docs/` (or
   use a `gh-pages` branch, or GitHub's "deploy from branch" with the folder at the root of
   the published branch). The site must live at the repository path `/Neelima/`, so
   publishing the repo with Settings, Pages, Source: `main` branch `/docs` folder (or
   `gh-pages` root) is enough.
2. Verify https://abhinavdatta.github.io/Neelima/ serves `index.html`; test a deep missing
   path (for example `/Neelima/foo/bar`) to confirm the custom 404 renders and "Back to
   home" lands on the site root.
3. If a custom domain is ever used: replace the base
   `https://abhinavdatta.github.io/Neelima/` in `sitemap.xml` (see the comment at the top of
   that file), `robots.txt`, and the `<link rel="canonical">`/`og:url` tags on all pages,
   and keep robots.txt and sitemap.xml in agreement.
4. User-site root (`user.github.io`) or any static host (Netlify, Cloudflare Pages, any web
   server): upload the folder contents as-is; all internal links are relative, so it works
   at a domain root without edits — only step 3's canonical/sitemap base update applies.
5. Optional owner follow-ups after publishing: submit the sitemap URL in Search Console,
   and confirm og:image resolves (it is a relative path today, which some scrapers resolve
   against the page URL — absolute is safer once the final domain is fixed, see section 10).

## 10. Remaining limitations or unfinished items

- No real-device or real-browser verification was possible here: owner should do a visual
  pass (desktop and 380/620/980 px widths), touch-test the mobile menu, lightbox and
  accordions, and confirm no horizontal overflow on narrow phones.
- og:image is a relative path (`assets/img/coding-home.jpg`) per the task spec; after the
  final domain is known, consider an absolute og:image URL for maximum scraper
  compatibility.
- `sitemap.xml` and `robots.txt` hard-code the `abhinavdatta.github.io/Neelima/` base; they
  must be regenerated if the site moves (noted in the sitemap comment).
- The legal pages summarize repository drafts that are themselves pending legal review; if
  the repository documents are revised, re-derive the two pages from them.
- Screenshot selection: the candidate list in the task brief (3q1-*, neelima-0623-study-*,
  03-terminal, 04-settings) was inspected and rejected on evidence: deterministic pixel
  analysis shows those captures come from older builds with a blue-navy (hue 220) or violet
  (hue 260) theme, while the shipped Verde design language is emerald on dark green-black
  (hue 140) — confirmed by the v0.6.20/v0.3.2 dated captures the design docs themselves
  cite, and by the light emerald `neelima-study-*` set. Using the older-theme images would
  have misrepresented the current application. `v0.3.2-mode-selection-20261129.png` was
  additionally rejected because it visibly predates Study mode ("Study tools are not
  implemented yet"). If the owner captures fresh Verde-theme screenshots of Study flashcard
  practice, the provider menu, skills panel or the terminal, the "Explore Neelima" grid can
  be extended with them.
- The 404 page ships with system font fallbacks (deliberately self-contained); it matches
  the design tokens but does not load the self-hosted woff2 files, to guarantee correct
  rendering from arbitrary deep URLs.

---

## 11. Version 2 (2026-12-25) — comparison against the owner's site draft and merge

The owner published their own version of the site (`neelima-website.zip`, uploaded
2026-12-25) and asked for both versions to be compared and a better one built. The
comparison, checked file by file and rendered side by side:

**Kept from the owner's draft (verified real, adopted)**

- The nine real screenshots of the current application build (home, mode selection,
  Study Mode, Languages, AI response language, Aurora, Appearance, Providers, Data
  controls). Both key shots were opened and compared against the live UI patterns
  (welcome layout, composer chips, status bar, settings footer with "All changes
  saved" / Cancel / Save settings) before adoption — they are genuine captures, so
  they satisfy the only-real-screenshots rule. Published as WebP+JPEG pairs
  (2.6 MB of PNG became about 0.9 MB of WebP at the same 1413 px).
- The app-window hero frame (hairline bar, three dots, centred title) around the
  hero screenshot.
- The download facts table (Operating system / Package / Runtime / Releases) and
  the numbered installation steps.
- The `licenses.html` page — a faithful adaptation of `docs/legal/THIRD-PARTY.md`
  (version 1.0-draft.1), now linked from the footer Legal column, the sitemap page
  and `sitemap.xml`.
- Scroll-reveal animation (IntersectionObserver, staggered, disabled under
  `prefers-reduced-motion`), `README.md`, `.nojekyll`, and the honest two-notice
  first-visit pattern this site already had.

**Kept from the assistant draft (correct, retained)**

- The release facts: the latest PUBLISHED GitHub release is v1.0.0
  ("RELEASE - V1.0.0", 19 December 2026, asset `Neelima_1.0.0_x64-setup.exe`,
  about 5.5 MB) — verified live against the GitHub Releases API while merging.
  The owner's draft labelled the current version "v2.11.1" and pointed Download at
  `releases/latest`; no v2.11.x installer is published, so `releases/latest`
  resolves to v1.0.0 and the label would show visitors a version that does not
  exist on the Releases page. The merged site shows the real release and adds an
  honest What's New card separating the repository changelog (v2.11.0–v2.11.2:
  localization, Languages page, window-drag fix, `.nelanguage` build fix) from the
  published installer.
- WebP+JPEG responsive images with explicit dimensions, absolute `og:image`,
  the SVG brand tile, the arrow-navigable lightbox with focus trap, the richer
  About prose, and the existing legal pages.

**Heading copy** de-duplicated ("Explore Neelima" / "Explore Neelima" became
"See the actual application.", "What's New" became "Recent updates.", "Get
Neelima" became "Download or read the source.").

**Verification of this version**: `scripts/check_neelima_site.py` — 74/74 checks
pass over all six pages (254 link/image/anchor references resolve; sitemap XML
valid with 6 URLs; one h1 per page; lazy-loading + dimensions on every grid
screenshot with the hero eager; no emoji; no external assets; fonts exactly the
three bundled families; external links only to the official repository and the
canonical origin; the real v1.0.0 asset URL present). Rendered check in a real
browser at 1440x900: top, hero frame, capabilities, screenshot grid, download
card, lightbox open/close and the licenses page all render correctly; no console
errors. Owner-side visual acceptance on GitHub Pages remains outstanding.
