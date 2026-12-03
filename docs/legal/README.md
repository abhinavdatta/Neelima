---
title: Legal and Open Source Documentation
version: 1.0-draft.2
status: Draft — pending legal review
effective: Not yet in force
updated: 2026-12-02
changes: Initial draft (2026-12-02). Draft 2 (2026-12-02) — the reviewed revision applied to Terms and Privacy.
---

# Legal and Open Source

This directory holds the source of the legal and attribution documents shown
inside Neelima under **Settings → Legal & Open Source**, and packaged with the
application as offline content.

| Document | File | What it covers |
| --- | --- | --- |
| Terms of Service | `TERMS.md` | Licence to use the app, user responsibilities, AI output, downloaded skills, permissions, warranty and liability |
| Privacy Policy | `PRIVACY.md` | Local storage, every outbound data flow, retention, uninstall behaviour and user choices |
| Third-Party Services and Credits | `THIRD-PARTY.md` | External AI providers, embedded web interfaces, local runtimes, GitHub, WebView2, bundled software |
| Open Source Licenses | generated | Per-package licence inventory shown in the application |

## Status

All three documents are **drafts** and are not in force. They describe the
current implementation; they are not legal advice and have not been reviewed by
a lawyer. Clauses that need professional review are marked `[lawyer review]`.

No legal entity, postal address, governing law or privacy contact has been
established for the project. The documents state that plainly rather than
inventing one.

## Metadata format

Each document starts with a small front-matter block:

```
---
title: Terms of Service
version: 1.0-draft.1
status: Draft — pending legal review
effective: Not yet in force
updated: 2026-12-02
---
```

`scripts/generate-legal.mjs` reads these blocks, embeds the documents into the
UI bundle, and writes the generated Open Source inventory. Both outputs are
checked in so the application works offline and builds do not require a
generator run.

## Regenerating

```
npm run legal:generate
npm run legal:check
```

- `legal:generate` rewrites `ui/src/legal/documents.generated.ts` and
  `ui/src/legal/licenses.generated.ts`.
- `legal:check` regenerates into memory and fails if the checked-in files
  differ, which keeps the inventory deterministic and in sync with the
  lockfiles.

The generator reads `Cargo.lock`, `ui/package-lock.json`, the repository
`LICENSE`, and the canonical licence texts in `src-tauri/licenses/`. It does
not contact the network.

## Adding a document

1. Add the Markdown file here with a front-matter block.
2. Register it in `DOCUMENTS` in `scripts/generate-legal.mjs`.
3. Run `npm run legal:generate`.
4. Add a page entry in `ui/src/components/LegalPane.tsx` if it needs its own
   sub-tab.
