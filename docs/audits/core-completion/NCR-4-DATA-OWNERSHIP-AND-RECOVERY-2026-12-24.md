# NCR-4 — Data Ownership, Import/Export and Recovery

**Date:** 2026-12-24
**Repository:** `C:\Users\abhi0\Desktop\New folder\zodecpy`
**Branch / commit:** `main` @ `ac23d2d` (worktree already dirty; no commits, pushes,
resets, stashes or reverts were made)
**Scope:** NEELIMA NCR-4 brief — audit and harden data ownership, local storage,
`.nelarchive` export/import, native rendering of imports, deletion, cloud
providers, integrity, recovery and privacy; add regression tests and produce all
NCR-4 deliverables.
**Owner:** Abhinav Datta.

Only the source and test files listed in §10 were edited for NCR-4. No visual
redesign, CSS layout change, installer change or new service was added. All
NCR-1/NCR-2/NCR-3 edits in the dirty tree were kept. Tool and vendor names are
not used in this report.

The application identifier is `com.neelima.app`. On Windows the Tauri app data
and config folders both resolve under the user's roaming application data
folder (`%APPDATA%\com.neelima.app`); the cache folder resolves under the local
application data folder (`%LOCALAPPDATA%\com.neelima.app\cache`). The exact
paths are shown at runtime in Data Controls → Overview.

---

## 1. Data inventory

Every category named in the brief was located in code. "Exported" means it can
travel in a `.nelarchive`; secrets are never exported.

| Category | Storage location | Owner / format | Retention and deletion | Exported |
| --- | --- | --- | --- | --- |
| Conversations / messages | App data `tasks/<task_id>/meta.json` (conversation id, title, provider, workspace, status, import provenance) and `tasks/<task_id>/transcript.jsonl` (one JSON entry per line: user prompts, assistant replies, tool calls, results, errors) | Local files written atomically for metadata; append with dedupe for transcript | Kept until the user deletes the conversation/task or wipes all conversations. Delete removes the whole task folder (tombstoned so a running task cannot recreate it) | Yes — `conversations/<conversation_id>.json` |
| Task history | Same `tasks/` records; `list_tasks` reads metadata. Imported tasks carry `import` provenance | Local JSON | Same as conversations | Yes — inside each conversation file |
| Attachments (original bytes) | App data `attachments/<task_id>/<sha256>.<ext>` plus `attachments-index.json` (task id, file, original name, mime, size, time) | Local files; per-file 15 MB and per-send 30 MB caps; validated names; index write is atomic temp+rename | Kept until the owning task is deleted. **Fixed in NCR-4 (BUG-0060):** conversation delete, task delete and wipe now remove the stored files and index records for the deleted tasks | Yes — `attachments/<original_task_id>/<sha256>.<ext>`; re-keyed to fresh task ids on import |
| Images / screenshots (Study capture) | Cache folder `screenshots/<dated name>.png|.jpg` (`ui_screenshot_save`; PNG/JPEG signature checked; 48 MB cap) | Local cache files | Cache folder; no automatic expiry sweep is implemented. Not removed by conversation deletion because screenshots are not tied to a task | No |
| Images in chat | Pasted images are part of the transcript entries and/or attachment store | Local JSON / attachment store | Same as the transcript/attachment owner | Transcript text yes; attachment bytes only when stored in the attachment index |
| Study documents (metadata, extracted text, subjects, cards, sessions, conversations) | WebView `localStorage` key `neelima.study.v1`, validated on read by `normalizeStudyData`; caps per category | Local WebView storage, JSON | Kept until overwritten/cleared in Study; included in archive when the user ticks "Include Study Mode conversations" | Optional `study.json` (redacted in NCR-4, BUG-0057) |
| Study PDF bytes | WebView IndexedDB database `neelima-study-files`, object store `files`, keyed by Study document id | Local WebView storage | Kept with Study; not in `.nelarchive` (known partial gap, BUG-0013) | No |
| Annotations (Study reader highlights/notes, card/session records) | Part of the Study record in `localStorage` (`neelima.study.v1`) or metadata inside Study document records; PDF annotation layer uses the same Study record | Local WebView storage | Same as Study data | Yes when Study is included in `.nelarchive` |
| Checkpoints | Workspace `<workspace>/.neelima/checkpoints.git` (git history of the workspace; sensitive files excluded; labels include excluded paths) plus checkpoint transcript entries in `transcript.jsonl` | Git repository inside the user's workspace, not app data | Kept with the workspace. Deleting a conversation removes its transcript entries but does **not** delete the workspace checkpoint git repository. Wipe does not touch workspaces | Checkpoint transcript rows are not a separate export field; checkpoint git history is not exported |
| User preferences | Config `settings.json` (theme, palette, sound, providers, workspaces, permission mode, retention, editor/terminal sizes, etc.); invalid file backed up and defaults loaded | Local JSON, atomic temp+rename, validated | Kept until edited; never deleted by conversation deletion or wipe; not in exports | No |
| Provider configuration | Config `settings.json` → `providers` (web profiles, local endpoints, API provider ids/kinds/names/models — no secrets). API keys and cloud tokens: see below | Local JSON | Kept until removed in Settings; not touched by data deletion; never exported | No |
| Credentials (secrets) | Config `api-credentials.json` (API keys) and `cloud-tokens.json` (cloud access/refresh tokens) — encrypted with the operating-system user protection mechanism; non-Windows builds refuse to persist plaintext | Protected blobs; only redacted views cross to the UI | Removed only by the matching provider disconnect/remove action; never exported or logged | **Never** |
| Cached content | Config `model-catalogue.json` (model lists/sync stamps); app data `provider-profiles/` (provider webview profile data/sessions); cache `datacontrols-imports/import-<uuid>.nelarchive` (share-link downloads); cache `screenshots/`; app data `verification/latest.json` (verification report cache) | Local files/WebView profiles | Kept until replaced or cleared. Share-link import downloads are not auto-deleted after import | No |
| Temporary files | `.part`, `.tmp`, `*.json.tmp`, `.import-<uuid>.part` temp files next to atomic writes | Local files | **Fixed in NCR-4:** failed archive/readable export writes remove their part file; failed attachment import writes remove their part file. Stale temp files from an earlier hard crash can remain | No |
| Logs | App data `neelima.log`, `neelima.log.1`, `neelima-error-report-<ms>.json`; app data `provider-bridge.log` (best-effort bridge log); `session-active` marker | Local text/JSON; 1 MB rotation; secret-shaped values redacted; path usernames redacted | Automatic expiry after `log_retention_days` (default 14; 0 = keep) at startup and hourly; manual delete per file or all in Data Controls → Logs. Deletion history records the action | No |
| App-owned records | App data `deletions.jsonl` (append-only deletion history), `cloud-exports-index.json` (provider file id → conversation ids), `attachments-index.json` | Local JSON/JSONL | Kept as evidence; deletion history is never uploaded or exported. Corrupt index behaves as empty; corrupt deletion-history lines are skipped | No |

**Not a secret in exports:** conversation titles, transcript text, tool arguments
and outputs, diffs, workspace/provider labels and Study payload text all pass
the outbound redaction policy before they enter an archive or a readable export.
Credential-shaped text that cannot be safely isolated is withheld with a visible
notice. Settings, API keys, provider sessions, cloud tokens, passwords and
cookies are never read by the exporter.

---

## 2. Data Controls interface audit

Surface: Settings → Safety & Data → Data controls (`DataControlsPane.tsx`),
sections Overview, Import, Export, Cloud accounts, Delete, Logs, Local archives,
Deletion history.

| Operation | Implementation | Consequence explanation / confirmation | NCR-4 result |
| --- | --- | --- | --- |
| Export data | Export section: select all or chosen conversations, optional Study payload, format choice (`.nelarchive`, Markdown, plain text), save dialog, result card with path, size, SHA-256, copy buttons, attachment warnings | Export does not destroy data; result reports omissions | Archive + readable formats added; warnings shown |
| Import data | Import section: choose file or paste Drive/Dropbox/OneDrive link; validation, integrity result, per-conversation preview with counts/duplicates; selective checkboxes; Study checkbox; commit | Import re-keys ids and never overwrites existing records; errors reported | Commit is now transactional per task with rollback and verification (BUG-0052) |
| Delete selected conversations | Delete section conversation list + scope radios: Local only, Cloud copies, Everywhere; shared `ConfirmDialog` names scope, state and consequences | Dialog states local permanence, cloud index scope and that local data stays for cloud-only; cloud accounts are shown in the cloud-file dialog | UI messages now state clearly when no cloud copy was found, when a cloud delete failed and the remote copy remains (BUG-0056) |
| Delete selected data categories | Logs section (per-file delete and delete-all), Local archives section (per-archive delete), Cloud accounts (per-file delete, revoke share), Delete all conversations (typed `DELETE ALL` + dialog) | Log/archive/cloud dialogs explain exactly what is deleted and what stays | Native `confirm()` replaced with `ConfirmDialog` (BUG-0054); archive deletion recorded in history (BUG-0055) |
| Delete all supported local user data | "Delete everything" deletes every conversation/task and their attachments (BUG-0060). Settings, credentials, logs, archives, Study localStorage and checkpoints have separate controls/owners | Dialog and card state that cloud exports/archives remain and can be re-imported; no single control claims to erase data it does not touch | Attachment cleanup added; scope text remains explicit |
| Review cloud-linked data | Cloud accounts cards show connection state/account, managed exports table, upload/download/revoke/delete; cloud export index backs "everywhere" | Cloud deletion dialog names provider, connected account, file, local impact and provider confirmation rule | Added dedicated confirmation dialog and honest result toasts |
| Manage connected storage providers | Google Drive, Dropbox, OneDrive cards with client-ID connect, account label, disconnect; TeraBox shown as "Link import only" with no fake connect form | Disconnect toast states the app token is removed and provider-side revocation is done on the provider security page | No change to provider scope |

Design check: the pane reuses existing `.dc-*` classes, `buttonClass`,
`ConfirmDialog` and `Icon`. It uses no new CSS and no native `alert`/`confirm`.
`ConfirmDialog` gives focus to Cancel, traps Tab and closes with Escape.

---

## 3. `.nelarchive` v1 format specification and verification

**File type:** ZIP archive, suggested extension `.nelarchive`.
**Format id:** `neelima-conversation-archive`.
**Current version:** `1` (readers accept exactly version 1; version > 1 is
refused with "newer than this app supports", version < 1 is refused with a clear
"cannot be migrated" message). There is no v0 archive in the wild; a future v2
must add a documented migration before the constant is raised.

| Member | Required | Content |
| --- | --- | --- |
| `manifest.json` | Yes | Format id, version, `app_version`, `generator`, `created_at_ms`, counts (conversations, tasks, messages, attachments), conversation summaries (id, title, task/message counts, start/end, provider, workspace), optional `study` summary, optional `attachment_files` (member, original name, mime), and `checksums`: map of member → `sha256:<hex>` for every data member |
| `manifest.sha256` | Yes | Lower-case hex SHA-256 of the exact `manifest.json` bytes, trimmed before comparison |
| `conversations/<conversation_id>.json` | Yes (one per conversation) | `{ conversation_id, title, tasks: TaskMeta[], entries: { original_task_id: TranscriptEntry[] } }`. Conversations and tasks use 32-hex ids; entries for unknown tasks are refused; a task declaring another conversation is refused |
| `study.json` | Optional | Study data (`conversations` array required). All strings are redacted on export. Format is shape-checked on import, never executed |
| `attachments/<original_task_id>/<sha256>.<ext>` | Optional | Original attachment bytes. Member name must validate (32-hex task id, safe file name); task id must exist in the selected conversation to be restored. Metadata is in `attachment_files`; missing metadata falls back to the member name and a conservative mime hint |

**Version history / migrations:** v1 is the first released format. The reserved
`attachments/` slot was activated in app 1.2.0 without a version bump because
the manifest fields are optional and older readers ignore unknown checksummed
members. No migration exists because there is no earlier version. Unknown
checksummed members are tolerated and ignored for forward compatibility.

**Validation rules (`datacontrols::validate_archive`):**
- Archive must be a regular file ≤ 1 GiB (`MAX_ARCHIVE_BYTES`).
- Manifest SHA-256 must match `manifest.sha256`.
- Format id and version must match; all checksummed members must exist and
  match `sha256:`; manifest conversation files must parse and agree with their
  ids; study shape must be valid.
- Decompression caps: 512 MiB per member, 4 GiB total, with the streamed read
  now checked against the remaining total budget on every chunk (BUG-0059).
- Member names are never used as filesystem paths. Known members are read by
  exact name; conversation ids and attachment member parts are validated
  separately, so path traversal or zip-slip cannot write outside the store.
- Manifest conversations or attachments without their file produce warnings
  (not silent success), shown in the import preview (BUG-0059).
- Corrupt/non-archive ZIPs and tampered members are refused before anything is
  written to the task store.

**Writer:** `build_archive_members` sorts conversations by start time/id,
redacts titles, transcript text, tool arguments/outputs, diffs and the Study
payload, computes checksums, writes data first and manifest last. Output goes
to a `.nelarchive.part` file and is renamed into place; failures remove the
part file.

**Import planning:** always re-keys conversation ids, task ids and transcript
entry ids (from the live monotonic counter), coerces `running` to `done`,
records `ImportInfo { imported_at, archive, original_id, original_conversation_id }`,
and re-keys attachment tasks to the new task ids. Duplicate imports therefore
add independent copies and never collide. Imported conversations use the same
task/transcript store as live chats, so they open through the normal Chat
renderer (rich Markdown/code/tool cards) with historical timestamps, provider
labels and deletion support. There is no requirement to open a provider website.

**Not supported:** v2+ archives, encrypted archives, archives above the caps,
and importing Markdown/plain-text exports.

---

## 4. Export

| Format | Status | Contents | Re-importable | Notes |
| --- | --- | --- | --- | --- |
| `.nelarchive` | Implemented and round-trip tested | Conversations, tasks, full transcripts, optional Study payload, stored attachments, manifest + checksums | Yes | Primary format for backup, restore and cloud upload |
| Markdown (`.md`) | Added in NCR-4 | Redacted readable conversations with headings per conversation/task, message kind and timestamp, tool calls/outputs and diff paths; no attachments/Study | No (documented one-way copy) | Uses the same outbound redaction policy; atomic write |
| Plain text (`.txt`) | Added in NCR-4 | Redacted readable conversation text with the same sections | No (documented one-way copy) | Same redaction; atomic write |
| PDF | Not implemented | — | — | No PDF engine is linked for export; README/roadmap record this gap. The application can read Study PDFs, but does not generate PDF reports |
| Other document formats (DOCX/HTML) | Not implemented | — | — | Not present in the code base; no new dependency was added |

Redaction coverage: conversation titles, task titles, transcript text, tool
arguments (recursively over JSON strings), tool outputs, diffs, provider/status
labels in readable exports and the whole Study JSON payload. The redaction
fails closed: credential-shaped content that cannot be isolated is replaced by
a visible withheld notice. Settings, API keys, cloud tokens, provider sessions,
passwords, cookies and internal credentials are never read by exporters.

Export failures: read errors for transcripts abort the export with the task id;
missing/unreadable attachments do not abort the archive but are listed in
`ExportResult.warnings` and shown in the result card and a warning toast
(BUG-0053). Share-link cloud uploads use the same `.nelarchive` writer. Interrupted
writes leave either the previous destination or no destination, not a partial
archive; `.part` is removed on a caught failure.

### 4.1 Export/import compatibility matrix

| Source → Destination | `.nelarchive` v1 | Markdown export | Plain-text export | Native Neelima Chat |
| --- | --- | --- | --- | --- |
| Current Neelima `.nelarchive` v1 | Round-trip tested (content, ordering, timestamps, Study, attachments re-keyed) | Rendered human-readable via Markdown renderer | Rendered as text | Yes — native task/transcript records |
| Older v1 without attachments/study metadata | Accepted; optional fields default, attachments absent | Yes | Yes | Yes |
| v2 or future version | Refused with update message | n/a | n/a | n/a |
| v0 / pre-release | Refused with migration-unavailable message | n/a | n/a | n/a |
| Foreign ZIP / corrupt archive / tampered member | Refused before write | n/a | n/a | n/a |
| Markdown / plain-text export | Not importable | Human-readable copy | Human-readable copy | Not applicable |
| PDF | Not exported | n/a | n/a | n/a |

---

## 5. Safe import workflow, native rendering and recovery

The workflow is: choose file or paste share link → download (if link, SSRF
guarded, size capped, cache temp file) → `validate_archive` → preview payload
with integrity status, counts, warnings, per-conversation content, duplicate
signal and Study summary → choose conversations → `plan_import` → commit →
verify → refresh task list.

**Confirmed gaps fixed (BUG-0052):**
- Metadata was rewritten with a raw `std::fs::write` after appending entries.
  It now goes through `HistoryStore::update_task` (atomic temp+rename, respects
  tombstones and task id validation).
- A failure after task creation left a partial running task on disk while the
  result counted only completed tasks. Each task now rolls back via
  `delete_task`; the error states explicitly that the partial task was rolled
  back or, if cleanup failed, reports that failure too.
- After writing, the command reads back `meta.json` and the transcript to verify
  status, import provenance, conversation id and entry count. A mismatch is an
  error and rolls the task back instead of reporting success.
- Attachment restore wrote directly to the target and ignored index-save errors.
  It now validates the parent directory against the canonical store root,
  writes a temp file and renames it, records the index atomically, and reports
  an index save failure instead of silently claiming restored attachments.
- A missing archive attachment member is reported as an error per planned item,
  not counted as restored.

**Application interruption during import:** a crash before `update_task` leaves
an imported task record with `status=running` and whatever transcript entries
were appended. Startup recovery (`recover_running_tasks`) marks it
`interrupted`, sets `ended_ms`, appends one uncertainty marker and never
replays it. The metadata is atomic, so a crash during the final rewrite leaves
either the running record or the complete imported terminal record, never a
half-written JSON file. Attachments already renamed into the store and indexed
are complete files; a crash before index save leaves an unreferenced file with
no index record (recoverable by re-import; not linked to a conversation). This
is recorded as a known residual recovery limit, not hidden.

**Preview duplicate detection:** checks live task ids and reports how many
tasks already exist. Import still creates fresh ids and labels the copy as
imported, so duplicate imports are safe by design.

---

## 6. Cloud storage capability matrix

Implementation lives in `cloud.rs` and `commands_data.rs`. All provider HTTP
traffic is HTTPS-only with DNS resolution checked against non-public addresses,
address pinning per hop, proxy disabled, manual redirect validation, response
size caps and content-type checks. OAuth state + PKCE (loopback) is used for
Drive/Dropbox; OneDrive uses the device-code flow. Tokens are stored in
`cloud-tokens.json` protected for the current OS user; one token slot per
provider (no multi-account per provider); the UI only receives a redacted view.
Non-Windows builds refuse plaintext token persistence.

| Capability | Google Drive | Dropbox | OneDrive | TeraBox |
| --- | --- | --- | --- | --- |
| Account connect | Yes — OAuth PKCE loopback, `drive.file` scope, user-supplied client ID | Yes — OAuth PKCE offline, user-supplied client ID | Yes — device-code flow, user-supplied client ID | No — no connect form |
| Auth refresh | Yes — refresh-token grant, one-minute early refresh, serialized refresh/file lock | Yes — same shared refresh path | Yes — same shared refresh path | No |
| Upload | Yes — multipart upload, appProperties `neelimaExport=v1` | Yes — `/Neelima Exports`, overwrite mode | Yes — upload session, 4 MiB chunks (implemented, not live-tested) | No |
| Download back | Yes — `files?alt=media` by id | Yes — `/files/download` by path | Yes — Graph item content by id | No |
| List remote exports | Yes — appProperties query, no trash | Yes — folder listing with pagination | Yes — folder children, 404 = empty | No |
| Remote metadata | Yes — id, name, size, created, shared, webViewLink | Yes — id/name/size/client_modified/path | Yes — id/name/size/createdDateTime | No |
| Shareable link | Yes — anyone reader permission; returns canonical `webViewLink` | Yes — public shared link; reuses existing link when present | Yes — anonymous view link (`createLink` scope anonymous) | No |
| Link permissions detail | Anyone-with-link reader (read-only) | Public view link (read-only) | Anonymous view link (read-only) | n/a |
| Link revocation | Yes — lists permissions, deletes `anyone` permissions | Yes — revokes shared link URL | Yes — lists permissions, deletes anonymous link permissions | No |
| File deletion | Yes — HTTP 204/200 or 404 treated as confirmed gone; other status = error | Yes — `delete_v2`, 409 `not_found` treated as confirmed gone; other = error | Yes — 2xx or 404 treated as confirmed gone; other = error | No |
| Account label | Yes — About user email (fallback label) | Yes — current account email (fallback label) | Yes — mail/userPrincipalName (fallback label) | None |
| Public share-link import | Yes — file id + Drive confirm-form replay | Yes — `dl=1` direct URL | Yes — `shares/u!<base64url>/content` | Detected only; explicit "no verified public API" error |
| Live provider verification | Not done in this environment | Not done | Not done | Not applicable |

**No fake endpoints:** no provider is shown as connectable without a real
implemented flow. TeraBox explicitly states its limitation and offers the manual
download fallback. No hosting service or website was created. Share links are
the existing provider-hosted links.

**Known limits:** one connected account per provider; list results are capped
(100 Drive/OneDrive, up to 10 Dropbox pages); uploads/downloads are bounded by
`MAX_DOWNLOAD_BYTES`; cloud operations are not exercised against live tenants
in this environment.

---

## 7. Cloud deletion workflow and verification

Two paths exist:

1. **Cloud accounts → per-file Delete.** The user clicks Delete on a managed
   export. The shared `ConfirmDialog` shows the file name, provider, connected
   account (when known), states that the request goes to the provider, that
   success is reported only after provider confirmation (or an "already gone"
   404), that a refused/disconnected request leaves the cloud copy, and that
   local archives/conversations are not deleted. On confirm,
   `ui_cloud_delete_export` calls the provider delete and returns
   `{ deleted, provider_confirmed, error? }`. The UI shows a success toast only
   when both `deleted` and `provider_confirmed` are true; otherwise it shows an
   error saying the provider did not confirm and the copy may remain. The local
   cloud-export index entry is removed only on success. A deletion-history
   record with scope `cloud-file` and the provider name is appended.
2. **Delete → scope Cloud copies / Everywhere.** `ui_data_delete_conversations`
   looks up matching entries in `cloud-exports-index.json` and deletes each
   through the same provider-confirmed helper. Results count attempted, deleted
   and failed per archive and return provider errors. Only locally removed tasks
   are listed in `removed_tasks`; the response includes a `cloud` object. The
   cloud index is updated for confirmed deletions; an index save error is
   reported. Unknown providers are now counted as attempted and failed
   (BUG-0056).

Local consequences: local scope deletes task folders and attachment files for
those tasks. Cloud-only scope never touches local data or attachments.
Everywhere deletes local tasks/attachments first/independently, then reports
cloud results separately; a cloud failure never deletes or hides local success
and never claims remote success.

Honest reporting fixed in NCR-4 (BUG-0056):
- Cloud-only scope with zero matching index entries now says nothing was deleted
  remotely and local data was untouched (no misleading "Deleted 0 task(s)
  locally" success line).
- Any failed cloud archive produces a warning/error that names how many remote
  copies remain in the provider account, with provider error details.
- Index update failures are surfaced.
- Provider delete helpers return success only on the provider's success status
  or its "not found" answer (already gone), never on a timeout, network error,
  5xx or 401/403.

**Remote deletion is not done through any provider website**: the user is not
asked to repeat supported deletion in two places. When the account is
disconnected or the provider refuses, the UI states that the remote copy
remains.

---

## 8. Recovery test report

| Scenario requested by the brief | Coverage / evidence | Result |
| --- | --- | --- |
| Interrupted export | Writer writes to `.part` then renames; failure path removes the part file. Existing destination is untouched until rename. Code review + readable export test checks no `.part` remains after success | Handled by design; a hard process kill during zip write can leave an ignored `.part` file that is not listed as an archive |
| Interrupted import | Per-task rollback on any write/verify error; atomic metadata; startup recovery closes a mid-import `running` record as `interrupted` with one uncertainty marker and no replay. History recovery test in `history.rs`; import verification/rollback logic reviewed (command glue is not mounted in unit tests because it needs a Tauri app handle) | Handled; live power-loss run was not executed |
| Corrupted archives | `tampered_member_fails_integrity`, `non_neelima_zip_is_rejected`, `list_archives_reports_corrupt_files_instead_of_hiding`, `unsupported_version_is_rejected_with_clear_error` | Passed |
| Missing attachments | `missing_manifest_attachment_is_reported_as_a_warning`; export missing attachment warning in UI test; import records a missing archive attachment error; missing local file is dropped from export with a warning | Passed / covered |
| Duplicate imports | `duplicate_import_plans_fresh_ids_twice`, preview duplicate count test, round-trip re-key test; import always mints fresh ids | Passed |
| Storage permission errors | Writes return errors from the store and are surfaced; atomic temp+rename and `.part` cleanup avoid partial destinations; save/index errors in import are now reported instead of ignored | Covered by error paths + code review; not fault-injected on a read-only folder |
| Cloud disconnection | Delete/list/upload/download call token retrieval first and fail with "no account connected" or refresh error; cloud deletion dialog/result says the remote copy remains on refusal | Covered by code review; live provider not tested |
| Failed remote deletion | Provider non-2xx (other than 404-already-gone) returns an error; cloud result reports failed count and "remote copy remains"; UI shows warning/error, never success | Covered by code review + helper tests for response parsing; live failure not injected |
| Application interruption during import | Atomic meta + per-task transactional write + startup `running` → `interrupted` recovery with no replay | Covered by existing recovery test + code review; real kill not executed |
| Recovery after restart | `history::tests::startup_recovery_marks_only_running_tasks_and_never_replays_them`; deletion history skips torn final line (`deletion_history_round_trips_newest_first_and_skips_corrupt_lines`); corrupt cloud/attachment index loads as empty; corrupt settings backed up and defaults loaded | Passed |
| Original data protection | Import writes new ids and never overwrites existing conversations; failed task write rolls back only the new partial task; settings/credentials are never touched by import/export/delete | Verified by tests and code review |

**Existing tests re-run and passed** (whole Rust and UI suites, see §9.1).

---

## 9. Privacy and security audit

| Check | Finding | Status |
| --- | --- | --- |
| Archive traversal protections | Members are read by exact known names; conversation ids are 32-hex; attachment member parts validate task id + safe file name; `attachment_store_file` validates digest/extension; archive delete rejects separators, `..`, leading dot and canonical parent escapes; attachment store checks canonical parent under store root on store and import; exports delete archive never follows a path outside `exports/` | Verified; tests `archive_delete_refuses_path_traversal`, `export_rejects_invalid_conversation_ids`, `attachment_store_names_and_caps_validate`, attachment import path check |
| File size limits | Archive file 1 GiB; per member 512 MiB; total decompressed 4 GiB; declarations and actual streamed bytes are checked against the remaining total budget (fixed BUG-0059); attachments 15 MB/file, 30 MB/send; screenshots 48 MB; cloud downloads and link previews capped; attachment upload archive cap checked before cloud upload | Verified; caps enforced in code; no dedicated zip-bomb fixture test |
| Decompression limits | `read_member_capped` now fails when a chunk would exceed the remaining total budget, not only when the declared size does | Fixed BUG-0059 |
| Malformed metadata | Manifest JSON, conversation JSON, Study shape, task/conversation ids, entry/task agreement are validated before any write; corrupt settings backed up; corrupt deletion history lines skipped; corrupt cloud/attachment index treated as empty; unknown checksummed members ignored | Verified; tests above |
| External link handling | Provider share links are detected by host allow-lists; downloads use pinned HTTPS client with redirect validation and HTML-content refusal for Drive/Dropbox/OneDrive; OneDrive share conversion restricts scheme; `ui_open_provider_page` allows only provider sign-in hosts; link metadata is HTTPS-only, SSRF guarded and image-inlined with raster-only checks; CSP forbids remote connections/images in the webview | Verified by code review + cloud tests |
| Secret redaction in exports | Transcript titles/text/tool args/outputs/diffs and now the Study payload pass outbound redaction; readable exports use the same policy; withheld content is visible; credentials/settings/tokens are never read by the exporter | Fixed BUG-0057; tests `exported_transcripts_redact_credential_shaped_text`, `study_payload_is_redacted_before_export`, `readable_exports_preserve_messages_and_redact_secrets` |
| Sensitive information in logs | `app_log` applies regex redaction to API keys, bearer tokens, password/secret assignments and user home path components before writing and when reading; log deletion only accepts exact allowlisted log/report names | Verified by app_log tests and code review |
| Token handling | Cloud and API tokens are stored only as protected blobs in config; refresh is serialized with a mutex and token-file lock; UI views are redacted; tokens are not written to logs or exports; non-Windows persistence refuses plaintext | Verified by code review + cloud tests; live token refresh not tested |
| Cloud account isolation | One token per provider key; each operation reads the token for that exact provider id; account email label is shown; provider endpoints are fixed constants (or Graph URLs constructed from fixed origins); no cross-provider token use | Verified; single-account-per-provider is a documented limit |
| Local database transactions | No SQL database is used. Metadata writes are atomic temp+rename; archive and readable export writes use temp+rename with cleanup; attachment import writes atomic files and saves the index atomically; deletion uses tombstones and refuses deletion of a running task/conversation | Fixed import/attachment durability (BUG-0052); deletion guard tests pass |
| Authorization boundaries | All Data Controls commands call the existing `ui` webview guard; command registration and permissions are enforced by `acl_coverage` / `ui_command_acl` tests (suite green); no new permission was added | Verified by full Rust suite |
| Deletion completeness | Conversation/task delete and wipe previously left attachment files and index records. Now they remove the deleted tasks' stored attachments and index records; errors are reported and failed files stay indexed | Fixed BUG-0060; test `deleting_tasks_removes_their_stored_attachments` |
| Destructive confirmations | Native `confirm()` removed from Data Controls for cloud delete, per-file log delete and archive delete; shared `ConfirmDialog` used; UI test fails if native `confirm()` is called | Fixed BUG-0054 |
| Audit evidence | Archive delete now writes a deletion-history record with scope `archive`; cloud and conversation deletions already record scope/provider/targets/removed/failed/errors (capped) | Fixed BUG-0055 |

**Residual limits (not fixed, recorded honestly):** Study PDF bytes remain in
WebView IndexedDB and are not in `.nelarchive` (BUG-0013 partial); a hard crash
can leave an unreferenced attachment file or a `.part` file; workspace
checkpoint repositories and screenshots are not erased by "Delete everything";
live cloud account operations were not exercised.

---

## 9.1 Verification gates (Windows, cargo/rustc 1.98.1, Node v24.16.0)

| Check | Result |
| --- | --- |
| `npm run test:rust` | **763 passed, 0 failed** (lib 681 + integration 82; 0 doc-tests) |
| `npm run test:ui` | **807 passed, 0 failed** |
| `npm run test:adapters` | passed (83 baseline tests unchanged) |
| `npm run test:extension` | **25 passed, 0 failed** |
| `cd ui && npx tsc --noEmit` | clean |
| `cd ui && npm run build` | exit 0 |
| `npm run changelog:check` | ok |
| `npm run legal:check` | ok |
| `npm run installer:legal:check` | ok |
| `git diff --check` | exit 0 |

Focused runs during the work: `datacontrols::tests` 24/24 passed; the focused
UI log/data test file 5/5 passed; the first readable-export test failed because
the test replaced the sampled "hello" message and was corrected; it was not a
product failure. One combined gate command used a wrong relative path for the
UI build (`ui/ui`); the build was re-run correctly from the UI folder and exited
0.

**New NCR-4 regression tests:**

| Area | Test |
| --- | --- |
| Missing manifest attachment warning | `datacontrols::tests::missing_manifest_attachment_is_reported_as_a_warning` |
| Study payload redaction | `datacontrols::tests::study_payload_is_redacted_before_export` |
| Markdown/plain-text readable export, redaction and atomic write | `datacontrols::tests::readable_exports_preserve_messages_and_redact_secrets` |
| Attachment cleanup on task deletion | `datacontrols::tests::deleting_tasks_removes_their_stored_attachments` |
| Shared ConfirmDialog for per-file log delete (no native confirm) | `ui/tests/data-logs-jsdom.test.js` per-file delete test |
| Export format selection (Markdown), archive-only Study exclusion and warning display | `ui/tests/data-logs-jsdom.test.js` Markdown export test |

Existing round-trip, tamper, version gate, duplicate import, traversal, deletion
history, cloud index, attachment archive/re-key and app-log retention tests were
re-run by the full suite and remain green.

**Not tested live:** desktop visual/native run, real Google Drive/Dropbox/
OneDrive tenants or OAuth consent, real network failures, read-only storage
fault injection, real OS crash/power loss, installer execution, non-Windows
runtime. UI tests use jsdom with stubbed Tauri commands; command glue that needs
a Tauri app handle is verified by code review and focused logic tests.

---

## 10. Bug summary and changed files

### 10.1 Newly confirmed NCR-4 defects (all fixed)

- **BUG-0052** — Import commit wrote `meta.json` with a raw non-atomic write,
  left partially written tasks on failure, did not verify the resulting
  conversation, wrote attachment files non-atomically and ignored attachment
  index-save errors. Fixed with `HistoryStore::update_task`, per-task rollback,
  read-back verification, atomic attachment writes with canonical path checks,
  index save error reporting and temp-file cleanup.
- **BUG-0053** — Export silently skipped missing/unreadable attachments and
  stopped scanning on a store-root canonicalize failure. Fixed with per-item
  warnings returned in `ExportResult`, displayed in the UI, and a non-aborting
  store-root check.
- **BUG-0054** — Data Controls used native `confirm()` for cloud file deletion,
  per-file log deletion and local archive deletion, without explaining the
  affected account, remote/local split or provider-confirmation rule. Replaced
  with the shared `ConfirmDialog` and explicit consequence text.
- **BUG-0055** — Local archive deletion was not written to the append-only
  deletion history even though an `archive` scope existed. Fixed; the command
  now records scope `archive`, target file, removed count and returns
  `history_recorded`.
- **BUG-0056** — Cloud deletion reporting and bookkeeping: unknown-provider
  index entries were not counted as attempted/failed, cloud index save errors
  were swallowed, and the UI showed a success line for cloud-only deletion with
  zero targets or with failed remote deletions. Fixed; results now state when
  nothing matched, when copies remain, and include index update errors.
- **BUG-0057** — The optional Study payload was added to archives without the
  outbound redaction pass. Fixed: the Study JSON is parsed, every string is
  redacted, then re-serialized.
- **BUG-0058** — Only `.nelarchive` export existed. Added redacted readable
  Markdown and plain-text export formats (one-way, documented) with format
  selection in Export and matching save-dialog filters. PDF/DOCX are recorded as
  not implemented.
- **BUG-0059** — Archive validation did not warn when the manifest listed an
  attachment whose member was absent, and the decompression budget was not
  checked against streamed chunks mid-read. Both fixed.
- **BUG-0060** — Deleting conversations, deleting a task or wiping all
  conversations left attachment files and index records on disk. Fixed with
  `delete_attachments_for_tasks` used by conversation deletion, wipe and
  `ui_task_delete`.

Prior BUG-0001…BUG-0051 records were not edited.

### 10.2 Changed source and test files

- **Rust logic/commands:** `src-tauri/src/datacontrols.rs` (export warnings,
  readable Markdown/text exports, Study redaction, missing-attachment warnings,
  decompression-budget check, part-file cleanup, attachment cleanup helper,
  tests), `src-tauri/src/commands_data.rs` (save-path/export format, import
  transaction/verification/rollback, attachment restore atomicity, archive
  deletion history, attachment cleanup on delete/wipe, cloud bookkeeping),
  `src-tauri/src/ui.rs` (`ui_task_delete` attachment cleanup).
- **Frontend:** `ui/src/components/DataControlsPane.tsx` (format selector,
  warnings, shared confirmation dialogs for cloud/log/archive deletion, honest
  cloud deletion result messages), `ui/src/tauri.ts` (format, warnings,
  attachment restore count and archive delete result types).
- **UI tests:** `ui/tests/data-logs-jsdom.test.js` (no native confirm, log and
  export tests).
- **Records:** this report, `BUG_REPORT.md` §19, `NEELIMA_ROADMAP.md` §18,
  `NEELIMA_WORK_DONE_LOG.md` NCR-4 entry.
