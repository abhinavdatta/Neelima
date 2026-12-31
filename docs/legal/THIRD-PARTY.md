---
title: Third-Party Services and Credits
version: 1.0-draft.2
status: Draft — pending legal review
effective: Not yet in force
updated: 2026-12-26
changes: Initial draft (2026-12-02); added screenshot engine references (2026-12-19); noted Neelima's own MIT + NO CLAUDE licence (2026-12-26); updated to MIT + No Capture licence (MITNC-1.1) (2026-12-31).
---

# Third-Party Services and Credits

> **Draft status.** This document lists the external services the application
> can contact and the software it bundles. It is descriptive, not an
> endorsement, and it is not legal advice.

Neelima is not affiliated with, endorsed by, or sponsored by any of the
services listed here. Names and marks belong to their owners.

Neelima's own licence is the MIT + No Capture License (MITNC-1.1): an MIT-style
licence that excludes entities training general-purpose or foundation AI
models on publicly available third-party works with asymmetric access
restrictions (Section 2). The full text is in the `LICENSE` file in the
repository and ships with the app as `LICENSE-Neelima.txt`.

## 1. External AI providers (API)

These are contacted only if you configure them and send a request.

| Service | Purpose | Official pages |
| --- | --- | --- |
| OpenAI | API models | https://openai.com/policies/terms-of-use/ · https://openai.com/policies/privacy-policy/ |
| Anthropic | API models (Claude) | https://www.anthropic.com/legal/consumer-terms · https://www.anthropic.com/legal/privacy |
| Google (Gemini API) | API models | https://ai.google.dev/gemini-api/terms · https://policies.google.com/privacy |
| DeepSeek | API models | https://api-docs.deepseek.com/ · https://www.deepseek.com/ |
| NVIDIA NIM | API models | https://www.nvidia.com/en-us/about-nvidia/privacy-policy/ · https://build.nvidia.com/ |
| OpenRouter | API model routing | https://openrouter.ai/terms · https://openrouter.ai/privacy |
| Custom endpoint | any OpenAI-compatible HTTPS endpoint you configure | your provider's own terms |

Providers may change endpoints, models, pricing or terms at any time. Check the
provider's current terms before use.

## 2. Embedded AI web interfaces

These load inside Neelima in an isolated browser profile, using your own
account and sign-in. Their terms govern that use, including whether automated
or embedded access is permitted.

| Service | Web address | Official pages |
| --- | --- | --- |
| ChatGPT | https://chatgpt.com | https://openai.com/policies/terms-of-use/ · https://openai.com/policies/privacy-policy/ |
| Claude | https://claude.ai | https://www.anthropic.com/legal/consumer-terms · https://www.anthropic.com/legal/privacy |
| Gemini | https://gemini.google.com | https://policies.google.com/terms · https://policies.google.com/privacy |

Sign-in for these sites may redirect through their own authentication domains
(for example Google accounts). Those redirects are the provider's, not
Neelima's.

## 3. Local model runtimes

| Runtime | Default endpoint | Notes |
| --- | --- | --- |
| Ollama | http://localhost:11434 | runs on your machine; not contacted unless you select it |
| LM Studio | http://localhost:1234 | runs on your machine; not contacted unless you select it |

Local runtimes are separate software with their own licences and terms. Neelima
does not bundle or redistribute them.

## 4. GitHub

Used for skill discovery and download only.

- API: `https://api.github.com`
- Raw content: `https://raw.githubusercontent.com`
- Official pages: https://docs.github.com/en/site-policy/github-terms/github-terms-of-service · https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement

Requests are anonymous: Neelima does not ask for or store a GitHub token.
Downloaded skills remain the property of their authors and are governed by
their own licences.

## 5. Microsoft WebView2

The Windows build renders its interface with the Microsoft Edge WebView2
runtime. If the runtime is missing, the installer downloads it from Microsoft
during installation.

- Product information: https://developer.microsoft.com/en-us/microsoft-edge/webview2/
- Microsoft privacy: https://privacy.microsoft.com/

WebView2 is proprietary Microsoft software and is not part of Neelima's open
source inventory.

## 6. Git

Workspace checkpoints invoke a local `git` executable when one is available.
Git is separate software (GPL-2.0), installed on your system, not linked into
Neelima and not redistributed with it.

## 7. Bundled software and libraries

Neelima bundles open-source libraries, web fonts and an icon set. Required
notices and full licence texts ship with the application in the installed
`licenses` directory and are also shown in Settings › Legal & Open Source › Open
Source Licenses.

| Component group | Licence | Notice |
| --- | --- | --- |
| Inter, JetBrains Mono, Plus Jakarta Sans, Space Grotesk | SIL OFL 1.1 | `THIRD-PARTY-NOTICES.md`, `OFL-*.txt` |
| cssparser, cssparser-macros, dtoa-short, option-ext, selectors | MPL-2.0 | `THIRD-PARTY-NOTICES.md`, `MPL-2.0.txt` |
| ICU4X crates, unicode-ident | Unicode-3.0 | `THIRD-PARTY-NOTICES.md`, `Unicode-3.0.txt` |
| `history` glyph derived from Google Material Icons | Apache-2.0 | `THIRD-PARTY-NOTICES.md`, `Apache-2.0.txt` |
| Remaining Rust crates and npm packages | mostly MIT / Apache-2.0 / ISC / BSD / Zlib | generated inventory in the application |

The generated inventory records each distributed package's version, licence
expression, selected licence, upstream repository and full licence text.

## 8. Screenshot engine references

The Study Mode screenshot engine in `ui/src/screenshot/` is Neelima's own code.
Its design studied two open-source projects:

| Project | Licence | How it is used |
| --- | --- | --- |
| simov/screenshot-capture (https://github.com/simov/screenshot-capture) | MIT | Its canvas crop scaled by device pixel ratio, binary clipboard image write and PNG/JPG export techniques were adapted for the screenshot engine. |
| Flameshot (https://github.com/flameshot-org/flameshot) | GPL-3.0-or-later | Design and algorithm reference only for region selection, annotation tools and the toolbar. No Flameshot code is copied, adapted or bundled, and Flameshot is not distributed with Neelima. |

Neelima does not bundle Flameshot, does not install the simov/screenshot-capture
browser extension and does not ship code from either project as a package.

## 9. Not integrated

**SkillsClaude is not integrated into Neelima.** It was investigated as a
possible catalogue provider and abandoned: its published rules do not permit
the access pattern that a native catalogue browser would require. No
SkillsClaude endpoint is contacted by the application.
