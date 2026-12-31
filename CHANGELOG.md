# Changelog

Newest first. Entries are written without dates on purpose — the version
numbers carry the order. Each release lists only features and fixes.

**Release policy:** a version is only written up here once its implementation, verification and release process are complete. Existing entries stay as written — a newer entry never rewrites what an older one recorded.

---

## v4.8.0 — Applied remake mockups, Resource Monitor Console tab, structured changelog view

- **Feature:** Task Manager remake with section tabs for Overview, CPU & memory, Storage & network, Processes, System processes, Embedded pages and Console.
- **Feature:** Task Manager sampler controls for pause/resume, 1s/2s/5s interval, refresh now, live status strip, hero metrics, trend charts and notes cards.
- **Feature:** Console diagnostics moved into the Resource Monitor Console tab; Console Logs is removed from the right-click context menu.
- **Feature:** Splash remake with three-step boot stepper, eight-petal flower mark, version chip and failure card with Close and Copy diagnostics.
- **Feature:** Mode selection remake with icon tiles, arrows and a restyled Coding activity banner.
- **Feature:** Study Mode Classic/New interface choice under Settings → Appearance.
- **Feature:** Release History shows structured sections, readable paragraphs and inline formatting.
- **Feature:** New SVG icons `cpu`, `drive`, `list`, `globe`, `pause` and `book`.
- **Fix:** SVG preview now keeps safe `<style>` blocks, CSS classes, gradients, masks, clip paths and markers, and scopes CSS per diagram.
- **Fix:** Usage view, Quality Center and repair actions now reach their backend commands.
- **Fix:** Changelog now lists only features and fixes in one or two lines per point.

## v4.6.0 — AIQ-8: integrated acceptance

- **Feature:** AIQ-8 acceptance pass connects requirements, implementation and tests across all AIQ phases.
- **Feature:** Security and privacy boundary checks and release-blocker list recorded for the AIQ programme.
- **Fix:** Manifest versions updated to 4.6.0.

## v4.4.0 — AIQ-7: controlled repair workflow

- **Feature:** Repair proposals require file scope and a test list, and persist with full traceability.
- **Feature:** Repair outcomes follow verification runs: fixed-unverified, failed or blocked, never auto-verified.
- **Feature:** Commands for repair propose, approve, decline and outcome derivation.
- **Fix:** Diagnosis no longer grants edit permission; approval only authorizes the listed changes.

## v4.2.0 — AIQ-6: in-chat verification engine

- **Feature:** `/verify <subject>` starts a verification run in the current conversation and shows a report card.
- **Feature:** Verification discovers matching requirements, bug entries, candidate test suites and evidence.
- **Feature:** Only allowlisted commands run: npm scripts, node tests, cargo test and tsc.
- **Feature:** Honest verdicts: unverified, broken, blocked, inconclusive or cancelled.
- **Feature:** Runs can be cancelled and stored verification history loads across sessions.
- **Feature:** Commands to start, cancel and list verification history.

## v4.0.0 — AIQ-5: usage capture, pricing and cost estimates

- **Feature:** Usage view with day, month and all-time summaries, pricing entries and budget threshold.
- **Feature:** Usage sources are labelled clearly and API provider events are marked estimated.
- **Feature:** Versioned user-declared pricing for input, output and cached tokens per million.
- **Feature:** Local usage log with rotation and a local pricing store.
- **Fix:** Cost estimates appear only when pricing exists for the event date.

## v3.8.0 — AIQ-4: browser AI consent enforcement

- **Feature:** Browser AI consent is enforced at runtime before every send.
- **Feature:** Emergency stop setting refuses all browser AI actions when enabled.
- **Feature:** Per-provider policy acknowledgement gates browser sends.
- **Feature:** Separate consent permissions for connect, prompts, UI automation, files and page context.
- **Feature:** Status bar shows a Browser AI active indicator.
- **Fix:** Consent is re-read on every send, so revocation takes effect immediately.

## v3.6.0 — AIQ-3: capability registry and context manager

- **Feature:** Provider Capability Registry tracks per-model fields with provenance.
- **Feature:** Dynamic Context Manager builds measurable context plans from registry capacity.
- **Feature:** Continue-in-place model switching and independent Coding/Study model choices.
- **Fix:** Unknown model capacity is reported as unknown and never guessed.

## v3.4.0 — AIQ-2: browser response delivery repair

- **Fix:** Browser assistant message push retries on transport loss without duplicate sequence numbers.
- **Fix:** Faster adaptive backstop cadence shortens browser response delivery delay.
- **Feature:** Delivery timeline instrumentation records metadata-only marks for diagnostics.
- **Fix:** Transcript append no longer re-reads the whole history on every append.
- **Fix:** Manifest version updated to 3.4.0.

## v3.2.0 — AIQ-1: core reliability and safety foundations

- **Fix:** Restored the missing browser consent command registration for delivery integrity.
- **Fix:** Credential path checks strip trailing dots and spaces before comparing names.
- **Fix:** Tasks that claim file writes without ledger proof record verified_writes as false.
- **Fix:** Provider bridge log is redacted and capped per line.
- **Fix:** Task metadata writes are atomic and corrupt legacy files warn instead of panicking.
- **Feature:** Reliability foundations across identity, task lifecycle, logging and recovery.

## v3.0.0 — Major update: ACL repair and AIQ presentation layer

- **Fix:** Granted ACL permissions for eleven commands that were registered but denied.
- **Feature:** AIQ presentation layer adds chatbar model picker, verification cards and repair cards.
- **Fix:** Manifest versions updated to 3.0.0.

## v2.11.3 — Languages page redesign

- **Fix:** Languages page split into Data-Controls-style section tabs with cards and shared heading hierarchy.
- **Fix:** Duplicate AI response language heading removed; behavior and localization keys stay unchanged.

## v2.11.2 — Build fix and Languages UI repair

- **Fix:** `.nelanguage` file association uses the array format required by tauri-utils so builds run.
- **Fix:** Added missing styles for helper classes, translation output, editor rows and selected toggles.

## v2.11.1 — Window-drag fix

- **Fix:** Maximized frameless window can be dragged to restore and move again.

## v2.11.0 — App-wide localization and language packs

- **Feature:** Application shell switches language with the selected locale.
- **Feature:** Languages home merges translation settings, packs, translate tool and translation editor.
- **Feature:** `.nelanguage` pack installation parses, validates and installs language packs.
- **Feature:** Translation editor browses all keys with English source and suggestions.
- **Feature:** Browser extension popup and options gain language assistance controls.

## v2.10.0 — Translation engine and reply-language override

- **Feature:** Translation engine with local, cloud and hybrid routing.
- **Feature:** Ollama and LM Studio local transports plus hosted provider support with explicit consent.
- **Feature:** Settings → Translation tab with routing, consent, cache and provider status.
- **Feature:** Per-message reply-language override for chat responses.
- **Feature:** Translation commands for translate, cancel, cache clear and probe.

## v2.9.0 — Data fixes, tab previews and localization foundation

- **Fix:** Deletion history renders again without repeated log errors.
- **Fix:** Conversation checkboxes work again in Export while Everything is selected.
- **Feature:** Editor tab hover preview shows structured facts instead of raw file text.
- **Fix:** Border style rule completed with no left-side-only line marks.
- **Fix:** Workspace checkpoint history modal keeps its own close controls.
- **Feature:** Localization Phase 1 adds About → Languages with application language settings.

## v2.8.2 — Border accent and snapshots modal fix

- **Fix:** Status colours now outline the whole border instead of a left-edge bar.
- **Fix:** Full workspace checkpoint history modal closes reliably with button, Escape and click-outside.
- **Fix:** Manifest version updated to 2.8.2.

## v2.8.1 — Settings save fix

- **Fix:** Settings save accepts the timer_alarm sound event again.
- **Fix:** Timer alarm sound control is back in Settings → Sound effects.
- **Fix:** Settings save failures are written to the application log.
- **Fix:** Missing Study test suites added to the UI test script.

## v2.8.0 — Bundled sounds, SVG-only interface and update check

- **Feature:** Eight bundled sound effects are copied to the sound folder on first start.
- **Feature:** Emoji-free interface uses SVG icons from the built-in icon set.
- **Feature:** About check-for-updates button queries the public releases API.
- **Fix:** Manifest version updated to 2.8.0.

## v2.7.0 — Settings card layout and test phases

- **Feature:** All Settings pages share one compact card layout.
- **Feature:** Developer Mode Test phases tab with ten ordered test phases.
- **Fix:** Changelog restyled without publish timestamps.
- **Fix:** Manifest version updated to 2.7.0.

## v2.6.3 — Sliding selection box fix

- **Fix:** Navigation rail sliding selection highlight is visible again.
- **Feature:** Settings category rail uses the same sliding selection box.
- **Fix:** Selection motion respects reduced motion and stays visible without animation.

## v2.6.2 — Study tab groups and Optimizations remake

- **Feature:** Study Mode tab groups with names, colors and context menus.
- **Feature:** Tab hover preview cards show title, format, page count, size and subject.
- **Feature:** Settings → Optimizations remade with compact control cards.
- **Fix:** Raw colors replaced with design tokens on touched surfaces.
- **Fix:** Manifest version updated to 2.6.2.

## v2.6.1 — Fresh-checkout test bootstrap repair

- **Fix:** Fresh checkout test run works after npm install by declaring esbuild.
- **Fix:** Cargo.lock package version matches the manifest again.
- **Fix:** Release History lookup uses the version row instead of the whole entry text.

## v2.6.0 — Chat remake: live coding and chat checkpoints

- **Feature:** Chat interface rebuilt with open typography and a lighter message layout.
- **Feature:** Live coding chip in the composer streams code changes inside the chat.
- **Feature:** Checkpoints live inside each chat; rail and context-menu entries are removed.
- **Feature:** Marketplace remade with hero, section tabs, featured tiles and review list.
- **Feature:** AI accuracy disclaimer on assistant responses.
- **Fix:** Navigation rail lists Home, Project, Browser, Search, Tools and Tasks only.

## v2.5.0 — Chat remake core, per-surface checkpoints and Optimizations

- **Feature:** Consecutive tool calls render as one collapsible agent-activity timeline.
- **Feature:** Approval cards show a Pending decision chip.
- **Feature:** Checkpoints moved into the chats, with a collapsible section in each conversation.
- **Feature:** New Settings › Optimizations tab for motion, preview length, streaming and token limits.
- **Feature:** Shared soft pulse and entrance motion for panes, checkpoints and message actions.
- **Fix:** Shared checkpoint actions use one timestamp normalization and one guarded snapshot flow.
- **Fix:** Manifest version moved from 2.4.0 -> 2.5.0.

## v2.4.0 — Reliability hardening

- **Feature:** Error classifier explains credential, rate-limit, network, sign-in and provider failures.
- **Feature:** Unknown or bug-shaped errors open a dismissible detail dialog with raw error and copy action.
- **Feature:** Startup failure screen gains the same copy and detail actions.
- **Fix:** Diagnostic logs, archives and local error reports expire after a set retention period.
- **Fix:** Audit fixes for stale generated changelog data, settle-cap stall, orphaned stylesheet and log redaction.
- **Fix:** Manifest version moved from 1.0.0 -> 2.4.0.

## v2.3.0 — Browser AI bridge improvements

- **Feature:** Images and screenshots upload through browser AI website upload controls with verification before send.
- **Feature:** Cookie-consent and CAPTCHA challenges pause the send and show a human verification notice.
- **Feature:** Expired browser sessions report session_expired and recover without losing task state.
- **Feature:** API and browser AI workflows stay separate and both supported.

## v2.2.0 — API live coding and verification engine

- **Feature:** Docked API live coding workspace streams code from hosted models with review and cancel.
- **Feature:** `npm run verify` runs the deterministic verification suite over build, UI, adapter, extension and Rust checks.
- **Fix:** ACL coverage test parses commands from any module and removes false stale warnings.

## v2.1.0 — Data ownership and cloud integration

- **Feature:** Settings Data Controls surface for overview, import, export, delete, cloud accounts and archives.
- **Feature:** Versioned `.nelarchive` export with SHA-256 manifest, integrity file and conversation data.
- **Feature:** Export single, multiple or all conversations; exports exclude settings and keys.
- **Feature:** Import preview with validation, selection and duplicate warnings before commit.
- **Feature:** Conversation, archive and cloud deletion with confirmation and history.
- **Feature:** Persisted digest-addressed attachment store with export and import.

## v2.0.0 — Unified conversation rendering

- **Feature:** Shared rich renderer across Main Chat, Study Mode, document reader and streaming preview.
- **Feature:** Syntax highlighting, language labels and copy action for code blocks.
- **Feature:** LaTeX math with accessible markup.
- **Feature:** Link preview cards fetch metadata only on click through an SSRF-guarded client.
- **Feature:** Image lightbox with zoom, rotate, copy, save and keyboard navigation.
- **Feature:** Streaming replies use stable block ids and a streaming caret.

## v1.6.0 — Browser human verification and session recovery

- **Feature:** Restored from one of the planned v1.1.0–v1.6.0 releases (**Implemented**): cookie consent and CAPTCHA detection pause the send and hand control to the user.
- **Feature:** Pause automation with the human_verification_required notice and resume with resume_after_verification (**Implemented**).
- **Feature:** Session expiry, redirects and disconnects are detected and recoverable (**Implemented**).
- **Feature:** Task and conversation state survive interruptions (**Implemented**).
- **Feature:** Browser provider tokens stay DPAPI-encrypted and are never shown or exported (**Implemented**).

## v1.5.0 — Browser AI interaction bridge

- **Feature:** Same provenance as v1.6.0 (**Implemented**): the adapter bridge drives browser AI provider pages.
- **Feature:** Images and screenshots upload through provider upload inputs and uploads are verified before send (**Implemented**).
- **Feature:** Provider attachment limits fail before clicking send with a clear message (**Implemented**).
- **Feature:** Isolated browser session per provider with its own profile and sign-in state (**Implemented**).
- **Feature:** API live coding and browser bridge remain separate workflows (**Implemented**).

## v1.4.0 — Application testing and verification engine

- **Feature:** Same provenance as v1.6.0 (**Implemented**): `npm run verify` runs deterministic build, unit, integration, end-to-end and API tests.
- **Feature:** Playwright browser testing in the verification run (**Implemented**).
- **Feature:** Native desktop check records PASS or BLOCKED per environment (**Implemented**).
- **Feature:** Screenshot capture works as evidence; automatic pixel-diff comparison is not built (**Partially implemented**).
- **Feature:** Console, network, app and backend logs are collected in the report (**Implemented**).
- **Feature:** Failures include evidence and a diagnosis prompt, and regression runs keep append-only history (**Implemented**).
- **Feature:** Reports use PASS, FAIL, SKIPPED, BLOCKED and NOT RUN states, shown in Settings › Developer (**Implemented**).

## v1.3.0 — API live coding workspace

- **Feature:** Same provenance as v1.6.0 (**Implemented**): docked coding workspace beside chat with live code streaming.
- **Feature:** Multi-file staging with sanitized paths and diff previews (**Implemented**).
- **Feature:** Explicit diff approval before any file write; writes go through ui_file_save (**Implemented**).
- **Feature:** Cancellation, recovery and clear separation between generated output, drafts and saved files (**Implemented**).

## v1.2.0 — Data controls and cloud integration

- **Feature:** Same provenance as v1.6.0 (**Implemented**): Import, Export and Delete controls in Settings › Data Controls.
- **Feature:** Conversation and attachment import/export with `.nelarchive` archives and SHA-256 manifests (**Implemented**).
- **Feature:** Google Drive, OneDrive and Dropbox workflows with secure OAuth tokens (**Implemented**).
- **Feature:** Local-only, cloud-only and delete-everywhere scopes with deletion history (**Implemented**).
- **Feature:** Manage cloud exports, share links and permissions for the three integrated providers (**Partially implemented**).
- **Feature:** Importing via neelima:// deep links needs the NSIS installer template (**Not implemented**).
- **Feature:** Automatic cloud synchronization is not built because exports are copies, not live sync (**Not implemented**).

## v1.1.0 — Unified chat rendering engine

- **Feature:** Same provenance as v1.6.0 (**Implemented**): one rendering engine for Main Chat, Coding, Study desktop/mobile, document reader and streaming preview.
- **Feature:** Markdown, tables, highlighted code blocks, LaTeX math, image galleries and SVG rendering (**Implemented**).
- **Feature:** Sandboxed HTML previews with Preview and Source modes and iframe CSP (**Implemented**).
- **Feature:** Link cards fetch metadata only on click through an SSRF-guarded client (**Implemented**).
- **Feature:** Streaming uses stable block ids and a streaming caret; imported and new conversations use the same pipeline (**Implemented**).
- **Feature:** Untrusted content stays safe with noopener links and injection warnings (**Implemented**).
- **Fix:** Streaming preview tail length moved to the Optimizations setting (`stream_preview_chars`).

## v1.0.0 — Study screenshots, highlighter, shortcuts and reader fixes

- **Feature:** Study screenshot tool for PDF pages, regions and multiple pages with annotations.
- **Feature:** Document highlighter toggle in the Study reader toolbar.
- **Feature:** Settings › Shortcuts lists app keyboard shortcuts.
- **Feature:** Per-mode provider model choice and refreshable discovered-model catalogue.
- **Fix:** Study document text selection and panel width clamping fixed.
- **Fix:** Collapse button removed from the Coding navigation rail; Study keeps its own hide/show control.
- **Fix:** Version 1.0.0 in the Cargo, Tauri and UI manifests.

## v0.8.5 — Tab grouping, previews and rich content foundation

- **Feature:** Editor tab groups with names, palette, menus, drag grouping and overflow scrolling.
- **Feature:** Delayed tab hover previews that clamp to the viewport.
- **Fix:** Chat text wrapping fixed for prose, long tokens, code blocks, tables and inline code.
- **Feature:** Pasted image previews and session echo in chat bubbles.
- **Feature:** Nested context submenus with disabled reasons and keyboard handling.
- **Feature:** Versioned rich-message foundation under `ui/src/rich` with safe SVG, HTML previews, charts, math, tables, links and images.

## v0.8.0 — Study on mobile and reader fixes

- **Feature:** Touch Study Mode layout for mobile with Home, Chats, Library and Practice tabs.
- **Feature:** Mobile Study is walled off from terminal, project files, coding tasks and system monitor.
- **Feature:** Mobile reader question opens the document conversation with the document attached.
- **Feature:** Mobile drafts and scroll position survive navigation.
- **Feature:** Study can use a signed-in browser AI chat.
- **Fix:** Working Stop button on both Study surfaces cancels requests without fake answers.
- **Fix:** Multi-format document reader and layout issues fixed.

## v0.6.23 — Study practice entry and card list

- **Fix:** Practice with nothing due starts a full round; an empty subject shows an add-card hint.
- **Fix:** Save review session shows only after grading at least one card.
- **Fix:** Starting a round reuses a paused timer or starts it from the subject page.
- **Fix:** Card drafts clear when switching subjects and long answers show in full.

## v0.6.21 — Developer Mode, activity bar and search

- **Feature:** Developer Mode diagnostics workspace with shortcut and Settings entry.
- **Feature:** Collapsed explorer becomes a compact activity bar with independent controls.
- **Feature:** Editor Settings split into its own scope separate from Application Settings.
- **Feature:** Project-wide search across file names and contents opens results in the editor.
- **Fix:** Hidden Animation Laboratory click sequence retired in favour of Developer Mode entry.

## v0.6.20 — Liquid Glass layout refinement

- **Fix:** Liquid Glass Settings card spacing keeps descriptions and controls inside panel edges.
- **Fix:** Appearance notes and Glow choices wrap cleanly at narrow widths.
- **Fix:** Reduced nested blur improves contrast and keeps glass surfaces translucent.
- **Fix:** Message surfaces stay lightly frosted with a transparent content canvas.

## v0.6.19 — Theme and wallpaper fixes

- **Fix:** Liquid Glass uses a coordinated light/dark palette instead of a blue backdrop.
- **Fix:** Removed reserved scrollbar gutter and hid the Settings panel scrollbar.
- **Feature:** Automatic wallpaper color sampling on Windows and GNOME Linux with local-only processing.

## v0.6.18 — Themes, resource monitor and safety

- **Feature:** Three visual styles: Material You + Soft Aero, Material UI and Liquid Glass.
- **Feature:** Wallpaper-based Material You colors with image sampling fallback.
- **Feature:** Application-like theme previews with light and dark thumbnails.
- **Feature:** Desktop System Resource Monitor for Windows, Linux and macOS.
- **Fix:** Sensitive files and folders restricted in listings; interrupted tasks recover as errors without replay.
- **Fix:** Palettes, surfaces, text contrast, settings scrolling and composer sizing refined.

## v0.5.9 — Legal and open source

- **Feature:** Settings › Legal & Open Source with Terms, Privacy, Third-party and Open source sections.
- **Feature:** Bundled draft Terms, Privacy Policy and Third-Party Services documents with version labels.
- **Feature:** Open Source Licenses list with package, version, licence, author and repository data.
- **Fix:** Licence search is case-insensitive and tolerant of separators and word order.
- **Fix:** Deterministic licence generator added and font, MPL and Unicode attribution texts corrected.

## v0.5.8 — Major update

- **Feature:** Task Manager in the global menu with CPU, GPU, memory, I/O and descendant processes.
- **Feature:** Console Logs in the global menu with frontend errors, rejections and native diagnostics.
- **Feature:** Local JSON diagnostic reports, panic capture and unclean shutdown recovery reports.
- **Fix:** Credentials and home-directory paths are redacted.
- **Fix:** Provider handling, process identity checks and managed process controls hardened.

## v0.3.2 — Security fixes

- **Fix:** Provider handling hardened with scoped outbound requests and stricter command authorization.
- **Feature:** Task Manager and Console Logs added to the global menu with diagnostic reports and crash detection.
- **Fix:** Credentials and home-directory paths are redacted.
- **Fix:** Process list covers verified descendants and rejects reused PIDs.
- **Feature:** In-app terms summary updated and navigation footer separated.

## v0.3.10 — Workspace and appearance

- **Feature:** Project Files explorer with editor tabs, inline preview and collapsible inspector.
- **Feature:** Desktop status bar shows active project, task, provider, terminal and editor position.
- **Feature:** Refreshed Colors supports Light, Dark, Pure dark, System and Custom modes.
- **Fix:** Workspace and task-history panels scroll independently and use denser layout.

## v0.2.53 — Settings and file preview

- **Feature:** Settings uses a dedicated preferences layout for providers, context, skills and safety.
- **Feature:** Files view pairs explorer with inline on-disk preview and separate editor drafts.
- **Feature:** Workspace context stays off until you choose files to share.
