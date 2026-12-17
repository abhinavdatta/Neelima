# Neelima

Neelima is a desktop app I built for myself and keep adding to. It has two sides: **Coding**, where you work on a project with an AI assistant, and **Study**, where you keep your notes and documents and ask questions about them. Everything runs on your own computer. There is no Neelima account, no telemetry, and nothing phones home — when you use an AI model, you use one you configured yourself (a browser chat signed in with your own account, your own API key, or a local model like Ollama).

**Current version:** 0.8.5 (16 December 2026)

## Coding mode

This is the original Neelima. Open a project folder, pick a model, describe the task. Chat, files, editor and terminal sit in one window so you can see what the assistant does and undo anything you don't like.

- **Home** — start a chat or carry on the current task.
- **Project Files** — file explorer, editor tabs, and a preview of what's on disk. Nothing is saved until you say so.
- **Browser** — embedded provider pages (ChatGPT and similar) signed in with your own session.
- **Terminal** — project-scoped commands in managed terminal sessions.
- **Tasks** — history of what ran, with details.
- **Task Manager** — right-click anywhere in the app. Shows Neelima and its child processes with CPU, GPU, memory and disk I/O readings. On Windows these include WebView2 processes when the system reports them.
- **Console Logs** — also on the right-click menu. Frontend and backend diagnostics, saved locally. Reports are only created when you ask for one; they are never sent anywhere automatically.

You decide what context goes with each request. Automatic context sharing is off until you turn it on. File writes and commands go through permission checks and, depending on your settings, an approval prompt first.

## Study mode

Study mode is the quieter side of Neelima. It's for reading material you saved yourself — notes, PDFs, pasted text — and asking questions about it.

- **Library** — subjects, documents and cards, all in one place.
- **Ask** — chat with a model about a document. The document is only sent when you press Send, and only the one you attached. There's a real Stop button while an answer is generating.
- **Practice** — flashcards with spaced repetition. Cards move boxes as you get them right; due cards come back up first.
- **Focus timer** — a simple session timer that keeps accurate time from timestamps, so locking your phone or closing the laptop doesn't break it.

Your study data stays in one local store on the device (`neelima.study.v1` in local storage; PDF bytes in IndexedDB). Nothing syncs, nothing uploads. Study answers come from whatever you set up in Settings: a browser chat signed in with your own account (ChatGPT, Claude, Gemini), an API provider, or a local model. With a browser chat, the page opens in its own window inside Study so you can sign in or check the conversation. The manual relay isn't offered in Study.

A few things Study mode does **not** have yet, on purpose: highlights and annotations in the reader, Exam/Study/Hybrid modes, and quizzes. They'd be easy to fake with buttons that do nothing, so they aren't there. The reader has page/zoom controls, Notes and Details — that's it for now.

### Study on mobile

When Neelima runs on Android or iOS, Study mode switches to a touch layout: Home, Chats, Library and Practice in a bottom bar, full-screen chats and reader with back buttons, big tap targets, and safe-area padding for notches and gesture bars. Settings stays in the app bar. Mobile Study can't reach the desktop terminal, files or Coding tasks — those surfaces simply aren't part of it.

One honest note: there is no native Android/iOS build yet. The mobile layout is real code in the web layer, picked by the operating system at runtime (not by window width), and it's covered by automated tests — but the Android/iOS app targets haven't been generated, and it hasn't run on a real phone. Treat mobile as work in progress, not a shipped app.

## Privacy, briefly

- No Neelima-hosted model, account, telemetry or update pings.
- Embedded provider pages use your own sign-ins. API providers see what you send them — read their terms.
- Diagnostic logs live in Neelima's local app data. Common credential patterns are redacted, but paths and error text can still be personal. Read a report before sharing it.
- The longer version is in [docs/legal/PRIVACY.md](docs/legal/PRIVACY.md), also available offline in **Settings → Legal & Open Source**.

## Where traffic goes

Neelima only touches the network for things you actually do:

| Destination | When |
| --- | --- |
| A local model on your machine (`localhost:11434` for Ollama, `localhost:1234` for LM Studio) | A task uses a local model. Loopback only. |
| Built-in API providers (`api.openai.com`, `api.anthropic.com`, `generativelanguage.googleapis.com`, `api.deepseek.com`, `integrate.api.nvidia.com`, `openrouter.ai`) | A task uses one of them, with your own key. |
| A custom API base URL you enter | Same as above. HTTPS and public addresses only — custom entries can't point at your LAN. |
| `api.github.com`, `raw.githubusercontent.com`, `github.com` | Browsing, installing or updating a GitHub skill. |
| Provider websites you open in the Browser area | Loaded by the embedded WebView with your sign-in. Neelima doesn't proxy or inspect that traffic. |
| Microsoft's WebView2 download | Installer only, when WebView2 is missing. |

There is no telemetry endpoint, no analytics, no crash upload and no update ping.

## Building it yourself

You need Node.js 20+, Rust (stable), and on Windows the C++ build tools plus WebView2.

```powershell
npm install
npm run test:ui
npm --prefix ui run build
cargo check --workspace
npm exec --prefix ui tauri dev
```

Package a desktop build with `npm exec --prefix ui tauri build`.

## Docs

- [Changelog](CHANGELOG.md)
- [Installing Neelima + the browser bridge](INSTALL.md)
- [Documentation index](docs/diagnostics/README.md)
- [Threat model](docs/diagnostics/THREAT-MODEL.md)
- [Browser extension guide](docs/diagnostics/BROWSER_EXTENSION.md)
- [Bridge protocol](docs/diagnostics/PROTOCOL.md)
- [Console logs and error reports](docs/diagnostics/CONSOLE-LOGS.md)
- [Legal documents](docs/legal/README.md)
- [Study design notes](docs/study/)

## License

MIT — see [LICENSE](LICENSE). Third-party notices ship with the app under `src-tauri/licenses/` and in **Settings → Legal & Open Source**. After changing dependencies, regenerate the inventory:

```
npm run legal:generate   # rewrite ui/src/legal/*.generated.ts
npm run legal:check      # fail if the checked-in copy is stale
```
