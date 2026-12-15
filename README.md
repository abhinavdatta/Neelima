# Neelima

Neelima is a local-first desktop workspace for building software with AI. It brings chat, project files, an editor, a terminal, provider sessions and task history together so you can work on a project and review changes in one place.

You choose the model or provider, the project folder and the context shared with each request. Neelima supplies the workspace and tools; hosted providers process requests according to their own terms and privacy policies.

**Current release:** v0.6.21 — Developer Mode, Activity Bar & OS-Aware Navigation · updated 2026-12-13.

## How Neelima works

1. Open **Home** to start a chat, or choose **Project** to select a folder.
2. Choose an embedded provider session, a configured API provider or a local model.
3. Write a task and decide what project context to share. Automatic context sharing is off until you configure it.
4. Review proposed file changes and commands. Neelima applies permission checks and approval prompts before protected actions.
5. Use **Project Files** to browse, preview or edit files, and use the project terminal for commands.
6. Open **Tasks** to review execution history. Right-click anywhere in the application for **Task Manager** resource readings or **Console Logs** and locally generated error reports.

The desktop interface is built with TypeScript and Preact. A Rust/Tauri backend provides filesystem, process, provider-session and application services. The UI communicates with those services through Tauri commands and events.

## Main areas

| Area | What it does |
| --- | --- |
| Home | Starts a new chat or continues the current task. |
| Project | Opens the folder picker and switches the active project. |
| Project Files | Shows the explorer, editor tabs, on-disk preview and file inspector. |
| Browser | Opens an embedded provider website using its own sign-in session. |
| Tasks | Lists task history and execution details. |
| Task Manager | Available from the global right-click menu. Shows Neelima and verified child processes, including WebView2 processes when Windows reports them, with available CPU, GPU, memory and process I/O metrics. |
| Console Logs | Available from the global right-click menu. Shows local frontend and native diagnostics, creates reports on request, and generates a recovery report after an unclean shutdown. Reports are not sent automatically. |
| Settings | Configures provider connections, local models, context, skills, safety and appearance. |
| Terminal | Runs project-scoped commands in managed terminal sessions. |

Task Manager reports readings for the tracked Neelima process group. Memory is the sum of that group's working sets, so it may differ from Windows app-group estimates. Windows may not expose every counter on every system; unavailable values are shown as unavailable. Shared WebView2 renderer resources cannot be assigned reliably to individual pages. Process I/O rates are not whole-drive utilization.

## Privacy and safety

- Neelima does not provide a hosted model service, a Neelima user account, telemetry or update pings.
- Embedded provider websites use their respective provider sessions. API providers process the information sent with your requests.
- Review each provider's terms, acceptable-use rules and privacy policy. You are responsible for your provider accounts and any restrictions or bans related to their use.
- Choose what workspace context to send. Review generated edits and commands before applying them.
- Neelima checks permissions and requires approval for protected operations. Its terminal stop action targets a managed Neelima session, not an arbitrary Windows process.
- Diagnostic logs and reports are stored in Neelima's local application data. Common credential patterns are redacted, but error text and paths can still contain private information; review reports before sharing. Panic reports may include a stack trace, while other forced exits may only be identified at the next launch.
- The full data-flow description, retention rules and uninstall behaviour are in the bundled [Privacy Policy](docs/legal/PRIVACY.md), which is also available offline in **Settings → Legal & Open Source**.

## Network destinations

Neelima does not contact a fixed set of servers in the background. It reaches
the network only for a feature you use, and the current build contacts these
destinations:

| Destination | When | Purpose |
| --- | --- | --- |
| A local model runtime on this machine, e.g. `http://localhost:11434` (Ollama) or `http://localhost:1234` (LM Studio) | A task uses a local model | Prompts and replies stay on the computer; only local/loopback hosts are accepted |
| `api.openai.com`, `api.anthropic.com`, `generativelanguage.googleapis.com`, `api.deepseek.com`, `integrate.api.nvidia.com`, `openrouter.ai` | A task uses one of the built-in API providers | Sends the request you configured, using the key stored for that provider |
| A custom API base URL you enter in Settings | A task uses a custom API provider | Same as above; custom endpoints must be HTTPS and resolve to a public address, so a custom entry cannot point at a private or loopback host |
| `api.github.com` and `raw.githubusercontent.com` | You browse, preview, install, check or update a GitHub skill | Repository metadata and skill file downloads |
| `github.com` | You open a skill's source link | Opens in your default browser, not inside Neelima |
| The provider web pages you open, e.g. `chatgpt.com` | You use the **Browser** area or a provider session | Loaded by the embedded WebView with your own login; Neelima does not proxy or inspect that traffic |
| Microsoft's WebView2 runtime download | Installer only, when WebView2 is missing | Performed by the installer, not by the application |

There is no telemetry endpoint, no analytics, no crash upload and no update
ping. The `update_check_opt_in` setting exists but no code acts on it.

## Screenshots

| Home | Global right-click menu | Task Manager |
| --- | --- | --- |
| ![Neelima Home](docs/screenshots/v0.3.2-home-20261129.png) | ![Global navigation context menu](docs/screenshots/v0.3.2-context-menu-20261129.png) | ![Neelima Task Manager](docs/screenshots/v0.3.2-task-manager-20261129.png) |

## Development

Requirements: Node.js 20 or newer, Rust stable, Microsoft C++ build tools and WebView2 on Windows, plus the platform prerequisites for Tauri 2 on other systems.

```powershell
npm install
npm run test:ui
npm --prefix ui run build
cargo check --workspace
npm exec --prefix ui tauri dev
```

Create a desktop package with:

```powershell
npm exec --prefix ui tauri build
```

## Documentation

- [Documentation index](docs/diagnostics/README.md)
- [Changelog](CHANGELOG.md)
- [Installation guide](INSTALL.md), including the one-command `scripts/install-bridge.ps1` installer for the browser bridge
- [Phase reports](docs/phases/README.md)
- [Threat model](docs/diagnostics/THREAT-MODEL.md)
- [Browser extension guide](docs/diagnostics/BROWSER_EXTENSION.md)
- [Bridge protocol](docs/diagnostics/PROTOCOL.md)
- [Console logs and error reports](docs/diagnostics/CONSOLE-LOGS.md)
- [Legal documents: terms, privacy, third parties](docs/legal/README.md)
- [Screenshots](docs/screenshots/)

## License

Neelima is distributed under the MIT license. See [LICENSE](LICENSE).

Third-party attribution ships with the application: notices and full licence
texts are in [`src-tauri/licenses/`](src-tauri/licenses/README.md) and in
**Settings → Legal & Open Source → Open Source**, which lists every distributed
package with its version, licence and text. Regenerate that inventory after a
dependency change:

```
npm run legal:generate   # rewrite ui/src/legal/*.generated.ts
npm run legal:check      # fail if the checked-in assets are stale
```
