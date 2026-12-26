---
title: Privacy Policy
version: 1.0-draft.2
status: Draft — pending legal review
effective: Not yet in force
updated: 2026-12-02
changes: Initial draft (2026-12-02). Draft 2 (2026-12-02) — review revision: corrected the "no outbound request" and local-runtime wording, added the skill library, settings backups and browser bridge, and clarified the DPAPI and CSP limits.
---

# Neelima Privacy Policy

> **Draft status.** This policy describes what the current build of Neelima
> actually does, established by inspecting the implementation. It has not been
> reviewed by a qualified lawyer and is not yet in force. Provisions marked
> **[lawyer review]** need professional review before publication, and
> provisions marked **[verify]** still need to be checked against the code.

## 1. Summary

- Neelima is a local desktop application. There is no Neelima account, no
  Neelima-operated server, no telemetry, no analytics and no automatic update
  or "phone home" request.
- Your settings, task transcripts, diagnostics, downloaded skills and workspace
  snapshots are stored on your own computer.
- Data leaves your computer only when you use a feature that requires it: an
  external AI provider you selected, GitHub when you browse or install a
  skill, Microsoft when the installer downloads the WebView2 runtime, or
  GitHub's public releases API when you press "Check for updates" in
  Settings › About (user-triggered only; the request contains no personal
  data and nothing from it is stored).
- If you use Ollama or LM Studio at their default local addresses, prompts are
  sent to that runtime on your own machine and do not leave your computer
  through Neelima. If you point Neelima at a runtime on another machine, they
  do.
- On Windows, API keys are encrypted for your Windows user account with
  Windows DPAPI. **[verify — state what happens on any other platform the
  application is shipped for, or state that Windows is the only supported
  platform.]**

## 2. Who is responsible

Neelima runs entirely on your device and is not operated as a service. The
maintainers do not receive, collect or have access to the data described in
this policy. Each external provider you choose to use decides for itself how it
handles the data it receives, and this policy cannot speak for it.

No legal entity, company or postal address has been established for the
project, so this draft does not name a data controller or a privacy contact.

**[lawyer review — decide whether a controller identity is required at all for
software that never transmits data to its authors, and establish a contact
channel and jurisdiction before this policy is published.]**

## 3. What is stored on your computer

### 3.1 Settings

`settings.json` in the application configuration directory
(`%APPDATA%\com.neelima.app` on Windows) holds appearance and theme choices,
the emergency-stop hotkey, permission mode, terminal and iteration limits,
the browser-bridge opt-in (see 4.6), and your provider definitions (including
any custom endpoint URL). It does not contain API keys.

If the file cannot be parsed, the application moves it aside as a timestamped
backup rather than overwriting it. These backups stay on disk until you delete
them.

### 3.2 API credentials

`api-credentials.json` in the same directory stores API keys. Each value is
encrypted with Windows DPAPI for the current Windows user and is bound to the
endpoint it was saved for, so a key cannot be redirected to a different host by
editing settings.

DPAPI protects the file from other Windows users and from someone reading the
disk offline. It does **not** protect keys from software running as your own
Windows user. A command that Neelima runs on your behalf, or any other program
you run, executes as that user.

Removing a provider in Settings deletes its stored credential. The file can
also be deleted manually; the affected keys then have to be entered again.

### 3.3 Task history and transcripts

Each task is stored under `tasks\<task-id>\` in the application data directory
(`%APPDATA%\com.neelima.app` on Windows):

- `meta.json` — task metadata such as title, timestamps and provider identity;
- `transcript.jsonl` — an append-only record of the conversation, including
  prompts, model replies, tool calls and tool results.

Transcripts can contain anything you typed, anything the model produced, and
content read from files or command output during the task, which may include
secrets that were present in those files. They are stored in plain text on
disk. The credential redaction described in 3.4 is stated for the diagnostic
log only. **[verify — confirm whether any redaction is applied to transcripts.]**

Deleting a task in the application removes its directory and therefore its
transcript. It does not remove anything outside the application's data
directory.

### 3.4 Diagnostic log and crash reports

- `neelima.log` (rotated to `neelima.log.1`, capped at 1 MiB with 8 KiB per
  line) records application events and diagnostics. Credential-like values are
  redacted before writing, as are user names inside Windows, macOS and Linux
  home-directory paths.
- `neelima-error-report-<timestamp>.json` files are created locally after a
  panic or an unclean shutdown. They contain diagnostic messages and may
  include file paths or error text.

Neither logs nor reports are transmitted automatically. They stay on disk until
you delete them or the application's data directory is removed. Review a report
before sharing it.

### 3.5 Embedded provider sessions

Provider web interfaces opened inside Neelima use an isolated WebView2 profile
per provider, stored under `provider-profiles\<profile-id>\` in the application
data directory. Cookies, local storage and sign-in sessions for those sites live
there, which is why a provider can stay signed in between launches.

You can clear a provider's session from Settings › Providers, which wipes that
profile directory. Removing the application's data directory removes all of
them.

### 3.6 Workspace snapshots

If you use checkpoints, Neelima keeps local Git snapshots in
`<workspace>\.neelima\checkpoints.git`. It also adds `/.neelima/` to the
workspace's own `.git/info/exclude` so your repository ignores it. Your own
`.git` directory is not modified otherwise.

Snapshots stay in the workspace until you delete them by deleting that
directory.

### 3.7 Skill library

Skills you download from GitHub or create locally are written to the
application's skill library on your computer. **[verify — give the directory,
and confirm whether it sits inside the application data directory, because that
decides whether "Delete app data" removes it (see 6 and 7).]**

## 4. What leaves your computer

At runtime, Neelima makes no automatic outbound request. A transfer happens
only in the situations below, each triggered by an action you take. The one
exception in time is the installer download in 4.4, which happens at
installation.

### 4.1 External AI providers (API keys)

If you add an API provider and send a prompt, the request goes directly from
your computer to that provider, authenticated with your key. Providers the
application can be configured with:

| Provider | Endpoint |
| --- | --- |
| OpenAI | `https://api.openai.com/v1` |
| Anthropic | `https://api.anthropic.com/v1` |
| Google Gemini | `https://generativelanguage.googleapis.com/v1beta` |
| DeepSeek | `https://api.deepseek.com/v1` |
| NVIDIA NIM | `https://integrate.api.nvidia.com/v1` |
| OpenRouter | `https://openrouter.ai/api/v1` |
| Custom OpenAI-compatible | the HTTPS endpoint you configure |

**Data transferred:** the prompt text, any attached files or images, the
conversation context you chose to include, and the tool-related messages the
agent sends while completing the task. The provider also receives ordinary
connection metadata such as your IP address.

**When:** when you send a message or when the agent continues a task using that
provider.

**Optional?** Yes. You can use the application without any cloud API provider.

The provider's own privacy policy governs what it does with that data. For a
custom endpoint, that provider is whoever operates the endpoint you entered.

### 4.2 Embedded AI web interfaces

When you open ChatGPT, Claude or Gemini inside Neelima, those sites load with
your existing sign-in and behave as they do in a browser. Prompts you type into
them are sent to that service under your account, together with normal browser
metadata. The application does not read your password, but the site's own
session cookies are stored in the isolated profile described in 3.5.

### 4.3 GitHub

Browsing, previewing and installing marketplace skills contacts
`https://api.github.com` and `https://raw.githubusercontent.com`. The
application sends repository and path queries and downloads public repository
content. It does not use a GitHub token, so requests are anonymous and GitHub
receives your IP address and the requested paths.

Downloaded skill content is written to the skill library described in 3.7.

### 4.4 Microsoft WebView2

The Windows installer downloads the WebView2 runtime from Microsoft if it is not
already installed. This is an installer-time request to Microsoft, not a
runtime request from the application.

### 4.5 Local model runtimes

Ollama (`http://localhost:11434` by default) and LM Studio
(`http://localhost:1234` by default) run on your own machine. Prompts sent to
them stay on your computer. If you configure a runtime address that points to
another machine, prompts go to that machine instead, and this policy does not
describe how it handles them.

### 4.6 Browser bridge

Settings include a browser-bridge opt-in. **[verify — describe what the bridge
is, what it exposes (files, commands, page content), whether it opens a local
listener or port, what it transmits to or receives from a provider's web page,
and whether it is off by default. This section cannot be finalised until that is
written from the implementation. A feature that connects a provider's web page
to local files is exactly the kind of data flow this policy exists to disclose.]**

## 5. What Neelima does not do

Verified in the current implementation:

- no telemetry, analytics, crash-reporting or session-replay SDK;
- no Neelima user account or sign-in;
- no automatic update check or "phone home"; the only update lookup is the
  manual button in Settings › About, which asks GitHub's releases API and
  stores nothing;
- no background uploading of logs, reports or transcripts;
- no advertising identifiers;
- no request to a Neelima-operated endpoint, because none exists.

The application's content security policy restricts the main interface (the app
shell) to local resources and inter-process communication, so the shell cannot
make arbitrary outbound requests. It does not govern the embedded provider
pages in 4.2, which are ordinary web pages and make their own requests.

This statement describes the current build. A future build that adds such a
feature must update this policy first.

## 6. Retention

| Data | Retained until |
| --- | --- |
| Settings | you change them or delete the data directory |
| Settings backups (unparseable file moved aside) | deleted manually or with the data directory |
| API credentials | you remove the provider or delete the file |
| Task transcripts | you delete the task or the data directory |
| Diagnostic log | rotated at 1 MiB; deleted manually or with the data directory |
| Crash reports | deleted manually or with the data directory |
| Provider sessions | you clear the session, or delete the data directory |
| Downloaded skills | you delete them **[verify — and whether the data directory removes them]** |
| Workspace snapshots | you delete `.neelima` in the workspace |

No server-side retention applies, because there is no Neelima server.

## 7. Uninstall behaviour

Verified from the generated Windows installer script:

- Uninstalling removes the application from its install directory.
- The uninstaller offers a **"Delete app data"** option. When that option is
  selected (or `/DELETEAPPDATA` is passed for an unattended uninstall), it
  removes both the roaming and local application data directories, which
  contain settings, credentials, transcripts, logs, reports and provider
  profiles.
- When the option is **not** selected, that data is left in place.

Uninstalling does not delete your workspaces, including any `.neelima`
snapshot directory inside them. It may not delete the skill library either,
depending on where it is stored. **[verify — see 3.7.]**

## 8. Your choices and rights

You can, without contacting anyone:

- inspect and delete any of the local files listed in section 3;
- remove a stored API key by removing its provider;
- clear a provider's sign-in session;
- delete individual tasks and their transcripts;
- run the application without any cloud provider;
- uninstall with the "Delete app data" option to remove stored application data.

Requests to a provider about data it holds must go to that provider.

**[lawyer review — statutory rights (access, erasure, portability,
objection), the applicable legal basis for any processing, international
transfer language, and a contact route for privacy requests must be added once
a controller identity and jurisdiction exist, if one is required.]**

## 9. Children

Neelima is a developer tool and is not directed at children. It does not
knowingly collect information from children, and it has no server that could
hold such information. External providers set their own age requirements.

## 10. Changes to this policy

This policy is versioned. Each version records an effective date and a change
history, and the version shown in the application matches the shipped build.
Material changes should be presented before they take effect.

## 11. Contact

No privacy contact address has been established for this project, so none is
listed. Do not treat any placeholder as a working contact.

**[lawyer review — an operational privacy contact is required before
publication.]**
