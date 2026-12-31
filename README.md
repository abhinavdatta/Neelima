# Neelima

**Local-first desktop AI workspace for coding and study.**

[Website](https://abhinavdatta.github.io/Neelima/) · [Download](https://github.com/abhinavdatta/Neelima/releases/latest) · [Changelog](CHANGELOG.md) · [Report a bug](https://github.com/abhinavdatta/Neelima/issues)

An AI workspace that brings conversations, coding, studying and intelligent workflows together in one desktop application. It runs on your own computer. There is no Neelima account, no telemetry and nothing phones home.

**Current version:** v2.11.3 · Windows 10 / 11 (x64) · Free and source-available (MIT + No Capture)

![Neelima home: the aurora workspace and one composer](neelima-website/assets/screenshots/home.png)

## What is Neelima?

Neelima is a desktop app that keeps your work on your own computer. It has two sides: **Coding**, where you work on a project with an AI assistant, and **Study**, where you keep your notes and documents and ask questions about them.

When you use an AI model, you use one you configured yourself: a browser chat signed in with your own account, your own API key, or a local model like Ollama or LM Studio.

Neelima puts chat, files, editor, terminal, permissions and task history in one place, with no cloud account in the middle. You decide what context goes with each request. Automatic context sharing is off until you turn it on.

## Capabilities

Every capability below is implemented in the current application.

- **AI Conversations** — Chat with a model in your own Neelima window. Use a browser chat signed in with your own account, an API provider with your own key, or a local model. Conversations and task runs are kept in local history.
- **Coding** — Open a project folder, pick a model, and describe the task. Chat, Project Files, editor tabs and Terminal sit in one window. File writes and commands go through permission checks and, depending on your settings, an approval prompt first.
- **Study Mode** — A quieter side for notes, PDFs and pasted text that you saved yourself. Library, Ask (a document is sent only when you press Send), Practice with spaced-repetition flashcards, and a Focus timer. Study data stays in local storage on the device.
- **AI Provider Flexibility** — Pick a provider for each task: browser chats (ChatGPT, Claude, Gemini), built-in API providers (OpenAI, Anthropic, Google Gemini, DeepSeek, NVIDIA, OpenRouter) with your own key, a custom HTTPS API base URL, or local models on Ollama or LM Studio.
- **Agentic Workflows** — The assistant can read and modify files in your workspace and run project-scoped commands in managed terminal sessions while it works on a task. You choose the permission mode and approve or deny actions.

### Study Mode notes

Study answers come from whatever you set up in Settings: a browser chat signed in with your own account (ChatGPT, Claude, Gemini), an API provider, or a local model. With a browser chat, the page opens in its own window inside Study so you can sign in or check the conversation.

Study mode does **not** have highlights and annotations in the reader, Exam/Study/Hybrid modes, or quizzes yet. A touch layout for Study exists in the web layer, but there is no Android or iOS build yet. Treat mobile as work in progress, not a shipped app.

## Screenshots

Fresh screenshots from the current Neelima build.

| Home: one composer, any provider | Choose your workspace: Coding or Study |
| --- | --- |
| ![Home](neelima-website/assets/screenshots/home.png) | ![Mode selection](neelima-website/assets/screenshots/mode-selection.png) |
| **Study Mode: read a document and ask about it** | **Settings · Languages: sub-sections for each language job** |
| ![Study Mode](neelima-website/assets/screenshots/study-mode.png) | ![Languages](neelima-website/assets/screenshots/languages.png) |
| **Settings · AI response language** | **Settings · Aurora: waves, bloom and flower** |
| ![AI response language](neelima-website/assets/screenshots/languages-ai.png) | ![Aurora settings](neelima-website/assets/screenshots/aurora.png) |
| **Settings · Appearance** | **Settings · Providers: browser sessions, API keys and local models** |
| ![Appearance](neelima-website/assets/screenshots/appearance.png) | ![Providers](neelima-website/assets/screenshots/providers.png) |
| **Settings · Safety & Data: Data controls** | |
| ![Data controls](neelima-website/assets/screenshots/data-controls.png) | |

## Download and install

Neelima is published on [GitHub Releases](https://github.com/abhinavdatta/Neelima/releases/latest).

- **Current version:** v2.11.3
- **Operating system:** Windows 10 / 11 (x64)
- **Package:** NSIS installer (`Neelima_2.11.3_x64-setup.exe`)
- **Runtime:** Microsoft WebView2 (downloaded by the installer when missing)
- **Licence:** MIT + No Capture (MITNC-1.1)

1. Open the GitHub Releases page.
2. Download the latest `Neelima_<version>_x64-setup.exe` installer.
3. Run it and follow the installer steps.
4. Start Neelima, then choose a provider in Settings.

## FAQ

**What is Neelima?**
A desktop AI workspace for coding and study. It runs on your own computer. There is no Neelima account, no telemetry and nothing phones home.

**Is Neelima free?**
The source code is published on GitHub under the MIT + No Capture licence (MITNC-1.1). AI providers you connect yourself may charge their own fees.

**Which operating systems does it support?**
Windows 10 and 11 (x64) is the supported desktop target today. The installer is an NSIS `.exe`. A mobile Study layout exists in the web layer, but there is no Android or iOS build yet.

**Does Neelima support local AI models?**
Yes. Ollama (`localhost:11434`) and LM Studio (`localhost:1234`) are supported. Local requests stay on loopback.

**Do I need an API key?**
No. You can use a browser chat signed in with your own account, or a local model. An API key is only needed if you choose an API provider.

**Which AI providers are supported?**
Browser chats (ChatGPT, Claude, Gemini) signed in with your own account; built-in API providers OpenAI, Anthropic, Google Gemini, DeepSeek, NVIDIA and OpenRouter with your own key; a custom HTTPS API base URL; and local models on Ollama or LM Studio.

**Does Neelima require an internet connection?**
Not for local models or for working with files in your workspace. An internet connection is used when you choose a browser chat or API provider, browse GitHub skills, or when the installer downloads Microsoft WebView2 if it is missing.

## What's New

### v2.11.3 — Languages page with sub-sections

The Languages page now uses the same sub-section tabs as Data controls: one pill tab for each language job, and one card at a time. The translation engine, translate tool and translation editor use the shared settings styles. The remaining Rust build errors are fixed, so `cargo run` starts the app again.

### v2.11.2 — File association and Languages page fixes

The `.nelanguage` file association now uses the array form that Tauri expects. Missing styles on the Languages page (hints, warnings, button rows, result cards and selected toggles) were added.

### v2.11.1 — Window-drag fix

On a maximized frameless window, a drag gesture now restores the window and moves it. Normal dragging is unchanged.

### v2.11.0 — App-wide localization, Languages home, translation editor

The application shell now switches with the language. The Languages page holds language packs, AI response-language settings, the translation engine and the translation editor.

Read the full history in [CHANGELOG.md](CHANGELOG.md).

## Privacy

- No Neelima-hosted model, account, telemetry or update pings.
- Embedded provider pages use your own sign-ins. API providers see what you send them. Read their terms.
- Diagnostic logs live in Neelima's local app data. Common credential patterns are redacted, but paths and error text can still be personal. Read a report before sharing it.
- The longer version is in [docs/legal/PRIVACY.md](docs/legal/PRIVACY.md), also available offline in **Settings → Legal & Open Source**.

### Where traffic goes

Neelima only touches the network for things you actually do:

| Destination | When |
| --- | --- |
| A local model on your machine (`localhost:11434` for Ollama, `localhost:1234` for LM Studio) | A task uses a local model. Loopback only. |
| Built-in API providers (`api.openai.com`, `api.anthropic.com`, `generativelanguage.googleapis.com`, `api.deepseek.com`, `integrate.api.nvidia.com`, `openrouter.ai`) | A task uses one of them, with your own key. |
| A custom API base URL you enter | Same as above. HTTPS and public addresses only. Custom entries cannot point at your LAN. |
| `api.github.com`, `raw.githubusercontent.com`, `github.com` | Browsing, installing or updating a GitHub skill. |
| Provider websites you open in the Browser area | Loaded by the embedded WebView with your sign-in. Neelima does not proxy or inspect that traffic. |
| Microsoft's WebView2 download | Installer only, when WebView2 is missing. |

There is no telemetry endpoint, no analytics, no crash upload and no update ping.

## Building it yourself

You need Node.js 20+, Rust (stable), and on Windows the C++ build tools plus WebView2.

```powershell
npm install
npm --prefix ui install
npm --prefix ui run build
cargo run --manifest-path src-tauri/Cargo.toml
```

Package the desktop build and the NSIS installer from the repository root with the project's own Tauri CLI (v2.13.1 in `ui/node_modules`, which the NSIS template needs):

```powershell
.\ui\node_modules\.bin\tauri build
```

The installer is written to `target/release/bundle/nsis/`.

## Documentation

- [Changelog](CHANGELOG.md)
- [Installing Neelima + the browser bridge](INSTALL.md)
- [Documentation index](docs/diagnostics/README.md)
- [Threat model](docs/diagnostics/THREAT-MODEL.md)
- [Browser extension guide](docs/diagnostics/BROWSER_EXTENSION.md)
- [Bridge protocol](docs/diagnostics/PROTOCOL.md)
- [Console logs and error reports](docs/diagnostics/CONSOLE-LOGS.md)
- [Legal documents](docs/legal/README.md)
- [Bug report and fix record](BUG_REPORT.md)
- [Study design notes](docs/study/)

The website source is in [neelima-website/](neelima-website/).

## License

MIT + No Capture License (MITNC-1.1). See [LICENSE](LICENSE) for the full text and [mitnc.net](https://mitnc.net/mitnc-1-1) for the licence home page. The licence is MIT-style, with one exclusion: entities that train general-purpose or foundation AI models on publicly available third-party works and asymmetrically restrict or gate access get no rights to use, copy, train on or evaluate the Work (Section 2). Neelima is source-available, not OSI open source. A copy of the licence ships with the app as `LICENSE-Neelima.txt` under `src-tauri/licenses/`, together with the third-party notices in **Settings → Legal & Open Source**. After changing dependencies, regenerate the inventory:

```
npm run legal:generate   # rewrite ui/src/legal/*.generated.ts
npm run legal:check      # fail if the checked-in copy is stale
```
