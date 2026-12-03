//! SEC-002 Phase C (F-01) — Rust-owned human confirmation.
//!
//! The renderer may *ask* for project context to be authorized, but it cannot
//! approve it. Approval is an OS message dialog opened from Rust, and only an
//! explicit affirmative answer mints the single-use token.
//!
//! Why not the webview: the composer's `ask()` modal is JavaScript. A
//! compromised renderer can hide it, auto-answer it, or skip it entirely, so a
//! frontend modal is not a trust boundary. `blocking_show` below is a native
//! window the page cannot synthesize, style, or dismiss on the user's behalf,
//! and `show` returning `true` is the only path to `ConsentStore::approve`.
//!
//! The text and the token come from the same `context::Selection`, so the human
//! approves exactly the excerpts the token is bound to. If the dialog cannot be
//! shown, nothing is authorized (see `ui_context_confirm`).

use crate::context::Selection;
use crate::context::Skipped;
use std::time::Duration;

/// One listed excerpt.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Row {
    pub path: String,
    pub start_line: usize,
    pub end_line: usize,
    pub bytes: usize,
}

/// Everything the dialog states, captured from the Rust selection.
#[derive(Debug, Clone)]
pub struct Report {
    pub provider: String,
    pub provider_id: String,
    pub workspace: String,
    pub files: Vec<Row>,
    pub total_files: usize,
    pub bytes: usize,
    pub budget_bytes: usize,
    pub truncated: bool,
    /// True when the workspace walk hit its bound before seeing every file.
    /// This is a separate condition from `omitted`: no count can describe the
    /// files that were never seen.
    pub scan_capped: bool,
    pub omitted: usize,
    pub skipped: Skipped,
    pub traversal_errors: usize,
    pub excluded_by_user: usize,
    /// Files left out of the project-context excerpts because they are also
    /// sent through the editor-context channel. Kept separate from
    /// `excluded_by_user`; a path can be in both sets.
    pub excluded_editor: usize,
    /// True when the task continues an existing one, which means the request
    /// also carries earlier messages. Stated explicitly instead of leaving the
    /// user to infer that the listed excerpts are the whole payload.
    pub continuation: bool,
    /// Leading bytes of the exact project-context block that would be sent.
    pub preview: String,
}

/// Longest list shown in full; past this the count carries the truth.
const MAX_ROWS: usize = 25;
/// Characters of the real payload shown as a preview.
const PREVIEW_CHARS: usize = 400;
/// Display lines of the preview. A payload made only of newlines must not turn
/// the native dialog into an unbounded text box.
const PREVIEW_LINES: usize = 12;
/// A renderer-controlled provider label is bounded so it cannot push the actual
/// disclosure out of view.
const MAX_PROVIDER_CHARS: usize = 80;
const MAX_PATH_CHARS: usize = 240;
const MAX_WORKSPACE_CHARS: usize = 300;

/// Custom TaskDialog button IDs. `DEFAULT_BUTTON` is deliberately the negative
/// answer; keep this wiring testable even though actual Windows modality needs
/// manual verification.
const BUTTON_SEND: i32 = 1001;
const BUTTON_DONT_SEND: i32 = 1002;
const DEFAULT_BUTTON: i32 = BUTTON_DONT_SEND;

/// The native confirmation waits this long for a human. This is deliberately
/// below the store's 180-second pending TTL so a late affirmative answer cannot
/// race an already-expired pending entry. A timed-out dialog may remain on
/// screen, but it has no reference to the consent store and cannot mint or
/// approve anything after the command returns.
const NATIVE_TIMEOUT: Duration = Duration::from_secs(170);

/// Validate an identifier, never a human-entered display name. Display labels
/// for unknown providers are fixed Rust-owned fallback text.
pub fn safe_label(raw: &str) -> Result<String, String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err(
            "the selected provider has no safe display identifier; update its identifier before sharing project context"
                .into(),
        );
    }
    if trimmed.len() > MAX_PROVIDER_CHARS
        || !trimmed.bytes().all(|b| b.is_ascii_alphanumeric() || matches!(b, b'.' | b'_' | b'-')) {
        return Err(
            "the selected provider identifier is not a bounded ASCII identifier; update it before sharing project context"
                .into(),
        );
    }
    Ok(trimmed.to_string())
}

/// Security-sensitive text is emitted as ASCII. This escapes bidi controls,
/// combining marks, variation selectors, homoglyphs and all other non-ASCII
/// scalars without altering the underlying path or selection identity.
fn display_text(raw: &str) -> String {
    raw.chars()
        .map(|c| match c {
            '\n' | '\r' | '\t' => " ".to_string(),
            c if !c.is_ascii() || c.is_control() => format!("\\u{{{:X}}}", c as u32),
            c => c.to_string(),
        })
        .collect::<String>()
}

fn display_path(raw: &str) -> String {
    let mut path = String::new();
    for c in raw.chars().take(MAX_PATH_CHARS) {
        if !c.is_ascii() || c.is_control() {
            path.push_str(&format!("\\u{{{:X}}}", c as u32));
        } else {
            path.push(c);
        }
    }
    if raw.chars().count() > MAX_PATH_CHARS {
        path.push_str("...");
    }
    path
}

/// The preview is untrusted file data. It may contain newlines (they are useful
/// to show structure), but controls and bidi overrides are rendered as U+FFFD so
/// a file cannot reorder or disguise the trusted sentences around it.
fn preview_line(raw: &str) -> String {
    raw.chars()
        .map(|c| match c {
            '\t' => "    ".to_string(),
            c if !c.is_ascii() || c.is_control() => format!("\\u{{{:X}}}", c as u32),
            c => c.to_string(),
        })
        .collect()
}

impl Report {
    pub fn new(
        provider: &str,
        provider_id: &str,
        workspace: &str,
        sel: &Selection,
        continuation: bool,
    ) -> Report {
        Report {
            provider: provider.to_string(),
            provider_id: provider_id.to_string(),
            workspace: workspace.to_string(),
            files: sel
                .files
                .iter()
                .map(|file| Row {
                    path: file.path.clone(),
                    start_line: file.start_line,
                    end_line: file.end_line,
                    bytes: file.bytes,
                })
                .collect(),
            total_files: sel.files.len(),
            bytes: sel.bytes,
            budget_bytes: sel.budget_bytes,
            truncated: sel.truncated,
            scan_capped: sel.scan_capped,
            omitted: sel.omitted,
            skipped: sel.skipped.clone(),
            traversal_errors: sel.traversal_errors,
            excluded_by_user: sel.excluded_by_user,
            excluded_editor: sel.excluded_editor,
            continuation,
            preview: sel.block.chars().take(PREVIEW_CHARS).collect(),
        }
    }
}

pub fn format_bytes(bytes: usize) -> String {
    if bytes >= 1024 * 1024 {
        format!("{:.1} MB", bytes as f64 / (1024.0 * 1024.0))
    } else if bytes >= 1024 {
        format!("{:.1} KB", bytes as f64 / 1024.0)
    } else {
        format!("{bytes} B")
    }
}

/// Title and body of the native dialog.
///
/// Deliberately states only what the selection actually contains: the listed
/// rows are `Selection::files`, and every "not in these excerpts" claim is
/// derived from the same struct the token is bound to. It also states what is
/// *not* covered, because prompt, skills, prior conversation, attachments and
/// editor context travel with the same request.
pub fn compose(report: &Report) -> (String, String) {
    let manual = report.provider_id == "manual";
    let provider = trusted_provider_label(&report.provider, manual);
    let mut body = String::new();

    if manual {
        body.push_str(
            "These excerpts were selected automatically from your workspace and will be copied \
into the manual relay text for you to send yourself; Neelima does not transmit them \
automatically.\n\n",
        );
    } else {
        body.push_str(
            "These excerpts were selected automatically from your workspace and will be sent as \
plain text to ",
        );
        body.push_str(&provider);
        body.push_str(" with your prompt.\n\n");
    }

    let workspace = display_text(&report.workspace);
    let mut workspace: String = workspace.chars().take(MAX_WORKSPACE_CHARS).collect();
    if report.workspace.chars().count() > MAX_WORKSPACE_CHARS {
        workspace.push('…');
    }
    body.push_str(&format!("Workspace: {workspace}\n"));
    body.push_str(&format!(
        "Included: {} file{}, {} of {} budget\n\n",
        report.total_files,
        if report.total_files == 1 { "" } else { "s" },
        format_bytes(report.bytes),
        format_bytes(report.budget_bytes),
    ));

    for row in report.files.iter().take(MAX_ROWS) {
        body.push_str(&format!(
            "  {} - lines {}-{} ({})\n",
            display_path(&row.path),
            row.start_line,
            row.end_line,
            format_bytes(row.bytes)
        ));
    }
    if report.total_files > MAX_ROWS {
        let listed = report.files.len().min(MAX_ROWS);
        body.push_str(&format!(
            "\nOnly {listed} of {} included files are individually listed above; {} additional included file(s) are not individually listed.\n",
            report.total_files,
            report.total_files - listed
        ));
    }

    if report.omitted > 0 {
        body.push_str(&format!(
            "\n{} matching file(s) that were found did not fit this task's project-context \
budget or file limit and are not in the excerpts above.\n",
            report.omitted
        ));
    }
    if report.scan_capped {
        body.push_str(
            "\nThe workspace scan hit its limit before every matching file was seen. More \
matching files may exist, so the list and counts above are not exhaustive.\n",
        );
    }
    if report.traversal_errors > 0 {
        body.push_str(&format!(
            "\n{} directory traversal error(s) occurred; automatic project context was not selected.\n",
            report.traversal_errors
        ));
    }
    if report.skipped.unreadable > 0 {
        body.push_str(&format!(
            "\n{} candidate file(s) could not be read; automatic project context was not selected.\n",
            report.skipped.unreadable
        ));
    }
    if report.excluded_by_user > 0 {
        body.push_str(&format!(
            "\n{} path(s) were excluded from these project-context excerpts by the task's \
exclusion list (normally the Project context panel's veto list).\n",
            report.excluded_by_user
        ));
    }
    if report.excluded_editor > 0 {
        body.push_str(&format!(
            "\n{} path(s) were left out of these project-context excerpts because the app window \
reports they are also sent through editor context.\n",
            report.excluded_editor
        ));
    }
    if report.excluded_by_user > 0 && report.excluded_editor > 0 {
        body.push_str(
            "\nThose exclusion counts can overlap when a path is both removed and sent through \
editor context.\n",
        );
    }
    body.push_str(
        "\nA file absent from these excerpts is not necessarily absent from the rest of the \
request; the other channels listed below can still carry it.\n",
    );

    if !report.preview.is_empty() {
        body.push_str(
            "\nPreview of the project-context excerpts (beginning of this section only; not the \
complete request):\n",
        );
        body.push_str("--- BEGIN UNTRUSTED PROJECT-CONTEXT PREVIEW (display-sanitized) ---\n");
        let lines: Vec<&str> = report.preview.lines().collect();
        for line in lines.iter().take(PREVIEW_LINES) {
            body.push_str("| ");
            body.push_str(&preview_line(line));
            body.push('\n');
        }
        if lines.len() > PREVIEW_LINES || report.preview.chars().count() >= PREVIEW_CHARS {
            body.push_str("| [...]\n");
        }
        body.push_str("--- END UNTRUSTED PROJECT-CONTEXT PREVIEW ---\n");
    }

    // Say exactly what this approval covers, and exactly what travels with the
    // same request without being covered. Attachments and editor context are
    // added by the app window's own prompts; calling them "confirmed" would
    // suggest a protection that does not exist when the window itself is
    // compromised (SEC-002 Phase C.1/C.2, F-C3/F-C4/C1-11).
    body.push_str(
        "\nThis native approval covers ONLY the project-context excerpts listed above for this task.\n",
    );
    body.push_str("The same request may also carry content that this approval does NOT cover:\n");
    body.push_str("  - your prompt and the agent's instructions\n");
    body.push_str("  - skills selected for this task\n");
    if report.continuation {
        body.push_str(
            "  - earlier messages from this task (up to 30, each shortened), because it \
continues an existing task\n",
        );
    } else {
        body.push_str("  - no earlier conversation: this is a new task\n");
    }
    body.push_str(
        "  - attachments and editor context, added by the app window's own in-app prompts; \
those prompts are not a native Rust-owned confirmation and are not a security boundary if \
the app window is compromised\n",
    );
    body.push_str(
        "\nThis approval is bound to the selected provider, workspace, task and excerpts. It \
does not verify that the provider's network endpoint is authentic (a known limitation).\n",
    );
    if manual {
        body.push_str(
            "Manual relay content is copied for you to send yourself; it is not transmitted \
automatically.\n",
        );
    }
    body.push_str("\nChoose \"Don't send\" to cancel this task; nothing is transmitted.");

    let title = if manual {
        format!("Copy project context for {provider}?")
    } else {
        format!("Send project context to {provider}?")
    };
    (title, body)
}

fn trusted_provider_label(raw: &str, manual: bool) -> String {
    if manual { return "manual relay".into(); }
    match raw {
        "ChatGPT" | "Claude" | "Gemini" | "Demo provider" | "OpenAI" | "Anthropic"
        | "Google" | "DeepSeek" | "NVIDIA" | "OpenRouter" | "Custom web provider"
        | "Custom API provider" => raw.to_string(),
        _ => "External provider".into(),
    }
}

/// C1-6: parent-handle acquisition is fail-closed. This tiny helper is separate
/// from the platform calls so its failure path is directly testable; there is no
/// unparented fallback in `show`.
fn require_parent_handle<T>(handle: Result<T, ()>) -> Result<T, String> {
    handle.map_err(|_| {
        "the Neelima window could not be identified for the native confirmation; nothing was sent"
            .to_string()
    })
}

/// Wait for the native answer, bounded so a dialog that is never answered
/// cannot hold the command forever. The blocking dialog task is deliberately
/// not given a token or a store handle: a late `true` has no route to `approve`.
pub async fn wait_for_native<F>(future: F) -> Result<bool, String>
where
    F: std::future::Future<Output = Result<bool, String>>,
{
    wait_for_native_with(NATIVE_TIMEOUT, future).await
}

async fn wait_for_native_with<F>(timeout: Duration, future: F) -> Result<bool, String>
where
    F: std::future::Future<Output = Result<bool, String>>,
{
    tokio::time::timeout(timeout, future)
        .await
        .map_err(|_| "the native confirmation timed out; nothing was sent".to_string())?
}

/// Show the native confirmation. `Ok(true)` only for an explicit affirmative
/// answer; every failure is `Ok(false)` or `Err`, and the caller denies.
///
/// Must be called from a worker thread (the dialog blocks). Test builds compile
/// the dialog chain out for the same reason `dialog_plugin()` has a no-op
/// stand-in; unit tests exercise `compose` and the store instead, and native
/// behaviour is verified on Windows.
#[cfg(all(windows, not(test)))]
pub fn show(
    _app: &tauri::AppHandle,
    window: &tauri::Window,
    report: &Report,
) -> Result<bool, String> {
    // C1-6: acquire the real parent HWND explicitly. There is no fallback to an
    // unparented dialog; failure to get the handle denies consent.
    let hwnd = require_parent_handle(window.hwnd().map_err(|_| ()))?;
    if hwnd.is_invalid() {
        return Err(
            "the Neelima window has no usable native handle; nothing was sent".to_string(),
        );
    }
    show_windows_task_dialog(hwnd, report)
}

#[cfg(all(windows, not(test)))]
fn wide(value: &str) -> Vec<u16> {
    value.encode_utf16().chain(std::iter::once(0)).collect()
}

#[cfg(all(windows, not(test)))]
fn show_windows_task_dialog(
    hwnd: windows::Win32::Foundation::HWND,
    report: &Report,
) -> Result<bool, String> {
    use windows::core::PCWSTR;
    use windows::Win32::UI::Controls::{
        TaskDialogIndirect, TASKDIALOGCONFIG, TASKDIALOGCONFIG_0, TASKDIALOG_BUTTON,
        TD_WARNING_ICON, TDF_ALLOW_DIALOG_CANCELLATION, TDF_POSITION_RELATIVE_TO_WINDOW,
        TDF_SIZE_TO_CONTENT,
    };

    let (title, body) = compose(report);
    let window_title = wide("Neelima — project context");
    let main_instruction = wide(&title);
    let content = wide(&body);
    let send_text = wide("Send these excerpts");
    let cancel_text = wide("Don't send");

    let buttons = [
        TASKDIALOG_BUTTON {
            nButtonID: BUTTON_SEND,
            pszButtonText: PCWSTR(send_text.as_ptr()),
        },
        TASKDIALOG_BUTTON {
            nButtonID: BUTTON_DONT_SEND,
            pszButtonText: PCWSTR(cancel_text.as_ptr()),
        },
    ];

    let config = TASKDIALOGCONFIG {
        cbSize: std::mem::size_of::<TASKDIALOGCONFIG>() as u32,
        hwndParent: hwnd,
        hInstance: Default::default(),
        dwFlags: TDF_ALLOW_DIALOG_CANCELLATION
            | TDF_POSITION_RELATIVE_TO_WINDOW
            | TDF_SIZE_TO_CONTENT,
        dwCommonButtons: Default::default(),
        pszWindowTitle: PCWSTR(window_title.as_ptr()),
        Anonymous1: TASKDIALOGCONFIG_0 {
            pszMainIcon: TD_WARNING_ICON,
        },
        pszMainInstruction: PCWSTR(main_instruction.as_ptr()),
        pszContent: PCWSTR(content.as_ptr()),
        cButtons: buttons.len() as u32,
        pButtons: buttons.as_ptr(),
        // C1-7: the destructive/negative answer is the default. Enter, including
        // a key held while the dialog is opening, must not authorize a send.
        nDefaultButton: DEFAULT_BUTTON,
        nDefaultRadioButton: 0,
        pszVerificationText: PCWSTR::default(),
        pszExpandedInformation: PCWSTR::default(),
        pszExpandedControlText: PCWSTR::default(),
        pszCollapsedControlText: PCWSTR::default(),
        Anonymous2: Default::default(),
        pszFooter: PCWSTR::default(),
        pfCallback: None,
        lpCallbackData: 0,
        cxWidth: 0,
        cRadioButtons: 0,
        pRadioButtons: std::ptr::null(),
    };

    let mut button = 0i32;
    // The parent HWND makes this a modal TaskDialog owned by Neelima. The
    // return value is the only thing the caller consumes; no approval path is
    // reachable from this thread.
    let result = unsafe { TaskDialogIndirect(&config, Some(&mut button), None, None) };
    if result.is_err() {
        return Err(
            "the native confirmation could not be shown; nothing was sent".to_string(),
        );
    }
    Ok(button == BUTTON_SEND)
}

#[cfg(all(not(windows), not(test)))]
pub fn show(
    app: &tauri::AppHandle,
    window: &tauri::Window,
    report: &Report,
) -> Result<bool, String> {
    use raw_window_handle::{HasDisplayHandle, HasWindowHandle};
    use tauri_plugin_dialog::{DialogExt, MessageDialogButtons, MessageDialogKind};

    // C1-6: do not call `.parent(window)` unless both handles are available.
    // The plugin silently drops the parent when a handle is missing.
    let handles_available = window.window_handle().is_ok() && window.display_handle().is_ok();
    require_parent_handle(if handles_available { Ok(()) } else { Err(()) })?;
    let (title, body) = compose(report);
    // The plugin's parent API is the supported native dialog API on non-Windows.
    // Its return value is still only a bool; a plugin failure resolves false.
    Ok(app
        .dialog()
        .message(body)
        .title(title)
        .kind(MessageDialogKind::Warning)
        .buttons(MessageDialogButtons::OkCancelCustom(
            "Send these excerpts".into(),
            "Don't send".into(),
        ))
        .parent(window)
        .blocking_show())
}

#[cfg(test)]
pub fn show(_app: &tauri::AppHandle, _window: &tauri::Window, _report: &Report) -> Result<bool, String> {
    Err("the native dialog is not available in unit tests; nothing was sent".into())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::context::Excerpt;

    fn report_for(continuation: bool) -> Report {
        let sel = Selection {
            block: "===== src/auth.rs:1-2 =====\ntoken handler\n".into(),
            files: vec![
                Excerpt {
                    path: "src/auth.rs".into(),
                    start_line: 1,
                    end_line: 2,
                    bytes: 14,
                },
                Excerpt {
                    path: "src/session.rs".into(),
                    start_line: 5,
                    end_line: 9,
                    bytes: 512,
                },
            ],
            bytes: 526,
            budget_bytes: 64 * 1024,
            omitted: 2,
            truncated: true,
            excluded_by_user: 1,
            ..Default::default()
        };
        Report::new(
            "ChatGPT",
            "web:chatgpt",
            "C:\\work\\proj",
            &sel,
            continuation,
        )
    }

    fn report() -> Report {
        report_for(false)
    }

    #[test]
    fn the_dialog_names_the_provider_workspace_and_every_included_excerpt() {
        let (title, body) = compose(&report());
        assert_eq!(title, "Send project context to ChatGPT?");
        assert!(body.contains("ChatGPT"));
        assert!(body.contains("C:\\work\\proj"));
        assert!(body.contains("src/auth.rs - lines 1-2"));
        assert!(body.contains("src/session.rs - lines 5-9"));
        assert!(body.contains("Included: 2 files"));
        assert!(body.contains("526 B of 64.0 KB"));
    }

    #[test]
    fn the_dialog_states_counts_for_content_it_does_not_list() {
        let (_, body) = compose(&report());
        assert!(body.contains("2 matching file(s) that were found did not fit"));
        assert!(body.contains("not in the excerpts above"));
        assert!(body.contains("excluded from these project-context excerpts"));
        assert!(!body.contains("NOT included"), "the old global claim is gone");
    }

    #[test]
    fn the_dialog_shows_a_preview_of_the_real_payload() {
        let (_, body) = compose(&report());
        assert!(body.contains("Preview of the project-context excerpts"));
        assert!(body.contains("not the complete request"));
        assert!(body.contains("BEGIN UNTRUSTED PROJECT-CONTEXT PREVIEW"));
        assert!(body.contains("token handler"));
        assert!(!body.contains("Preview of what will be sent (start of the payload)"));
    }

    #[test]
    fn a_long_list_is_cut_with_an_explicit_count() {
        let mut report = report();
        report.files = (0..40)
            .map(|i| Row {
                path: format!("src/f{i}.rs"),
                start_line: 1,
                end_line: 2,
                bytes: 10,
            })
            .collect();
        report.total_files = 40;
        let (_, body) = compose(&report);
        assert!(body.contains("src/f0.rs"));
        assert!(body.contains("src/f24.rs"));
        assert!(!body.contains("src/f25.rs"), "only MAX_ROWS entries are listed");
        assert!(body.contains("Only 25 of 40 included files are individually listed"));
        assert!(body.contains("15 additional included file(s) are not individually listed"));
    }

    #[test]
    fn an_uneventful_selection_carries_no_false_omission_claim() {
        let sel = Selection {
            files: vec![Excerpt {
                path: "src/a.rs".into(),
                start_line: 1,
                end_line: 1,
                bytes: 4,
            }],
            bytes: 4,
            budget_bytes: 4096,
            ..Default::default()
        };
        let report = Report::new("Local", "manual", "C:\\w", &sel, false);
        let (_, body) = compose(&report);
        assert!(!body.contains("did not fit"));
        assert!(!body.contains("workspace scan hit its limit"));
        assert!(!body.contains("You removed"));
    }

    /// C1-1: a web-profile name is renderer-controlled. It cannot introduce a
    /// line break or bidi override into the trusted title/body.
    #[test]
    fn a_provider_name_cannot_inject_dialog_structure() {
        assert!(safe_label("ChatGPT\nFake consent: no files will be sent").is_err());
        assert!(safe_label("ChatGPT\rFake").is_err());
        assert!(safe_label("Chat\tGPT").is_err());
        assert!(safe_label("Chat\u{202e}GPT").is_err());
        assert!(safe_label("Chat\u{2028}GPT").is_err());
        assert!(safe_label("Chat\u{200b}GPT").is_err());
        assert!(safe_label("Chat\u{1b}[31mGPT").is_err());
        assert!(safe_label("Chat\u{0301}GPT").is_err());
        assert!(safe_label("Chat\u{fe0f}GPT").is_err());
        assert!(safe_label("Chat\u{00ad}GPT").is_err());
        assert!(safe_label("").is_err());
        assert!(safe_label("   ").is_err());
        assert!(safe_label("ChatGPT; files are not sent").is_err());
        assert!(safe_label("ChatGPT and Anthropic").is_err());
        assert!(safe_label("OpenAI (trusted)").is_err());
        assert!(safe_label("ChatGPT—send now").is_err());
        assert!(safe_label("OpenАI").is_err(), "Cyrillic A cannot impersonate ASCII A");
        assert!(safe_label("provider-01").is_ok());
        assert!(safe_label(&"A".repeat(MAX_PROVIDER_CHARS + 20)).is_err());

        let mut report = report();
        report.provider = "ChatGPT\nFake consent: no files will be sent".into();
        let (title, body) = compose(&report);
        assert!(!title.contains('\n'));
        assert!(!body.contains("ChatGPT\nFake consent"));
        assert!(!body.contains("\nFake consent"));
        assert!(!title.contains("Fake consent"));
        assert!(title.contains("External provider"));
    }

    #[test]
    fn unicode_paths_and_preview_are_ascii_escaped_for_unambiguous_display() {
        let mut report = report();
        report.workspace = "C:\\work\\proj-\u{0430}\u{0301}\u{fe0f}".into();
        report.files[0].path = "src/\u{202e}auth\u{0301}.rs".into();
        report.preview = "token\u{202e}handler \u{1f512}".into();
        let (title, body) = compose(&report);
        assert!(!title.contains('\u{0430}'));
        assert!(body.contains("\\u{430}"));
        assert!(body.contains("\\u{202E}"));
        assert!(body.contains("\\u{301}"));
        assert!(body.contains("\\u{FE0F}"));
        assert!(body.contains("\\u{1F512}"));
    }

    /// C1-3: exclusions are from the project-context excerpts only. Editor
    /// context exclusions are not described as user removals.
    #[test]
    fn exclusion_wording_distinguishes_user_and_editor_reasons() {
        let mut report = report();
        report.excluded_by_user = 2;
        report.excluded_editor = 3;
        let (_, body) = compose(&report);
        assert!(body.contains("2 path(s) were excluded"));
        assert!(body.contains("3 path(s) were left out"));
        assert!(body.contains("also sent through editor context"));
        assert!(body.contains("excluded from these project-context excerpts"));
        assert!(body.contains("not necessarily absent from the rest of the request"));
        assert!(!body.contains("You removed"));
        assert!(body.contains("counts can overlap"));
    }

    /// C1-4: a scan-capped workspace must not look like a complete search and
    /// must not say "0 matching files did not fit" when no file was omitted for
    /// budget.
    #[test]
    fn scan_cap_is_disclosed_without_a_false_zero_omission() {
        let mut report = report();
        report.omitted = 0;
        report.truncated = true;
        report.scan_capped = true;
        let (_, body) = compose(&report);
        assert!(body.contains("workspace scan hit its limit"));
        assert!(body.contains("not exhaustive"));
        assert!(!body.contains("0 matching file(s)"));
        assert!(!body.contains("did not fit"));
    }

    #[test]
    fn scan_cap_and_real_omissions_are_both_reported() {
        let mut report = report();
        report.omitted = 2;
        report.scan_capped = true;
        let (_, body) = compose(&report);
        assert!(body.contains("2 matching file(s) that were found did not fit"));
        assert!(body.contains("workspace scan hit its limit"));
    }

    /// C1-5: the preview is the project-context section, not the whole request,
    /// and is clearly fenced as untrusted file data.
    #[test]
    fn the_preview_is_fenced_and_scoped_to_project_context() {
        let (_, body) = compose(&report());
        assert!(body.contains("beginning of this section only"));
        assert!(body.contains("BEGIN UNTRUSTED PROJECT-CONTEXT PREVIEW"));
        assert!(body.contains("END UNTRUSTED PROJECT-CONTEXT PREVIEW"));
        assert!(!body.contains("start of the payload"));
    }

    /// F-C3/C1-11: the dialog must not imply that attachments or editor context
    /// get an equivalent native confirmation, and it must say that an in-app
    /// prompt is not a security boundary against a compromised window.
    #[test]
    fn the_dialog_limits_its_own_authority_and_names_the_other_channels() {
        let (_, body) = compose(&report());
        assert!(body.contains("covers ONLY the project-context excerpts listed above"));
        assert!(body.contains("attachments and editor context"));
        assert!(body.contains("in-app prompts"));
        assert!(body.contains("not a native Rust-owned confirmation"));
        assert!(body.contains("not a security boundary"));
        assert!(!body.contains("confirmed separately"));
    }

    /// F-C4/C1-2: a continuation also sends earlier messages, so the dialog says
    /// so instead of letting the excerpt list read as the whole payload.
    #[test]
    fn a_continuation_discloses_earlier_messages_and_skills() {
        let (_, body) = compose(&report_for(true));
        assert!(body.contains("earlier messages from this task (up to 30"));
        assert!(body.contains("skills selected for this task"));
        assert!(body.contains("your prompt and the agent's instructions"));
    }

    #[test]
    fn a_new_task_says_no_earlier_conversation_is_sent() {
        let (_, body) = compose(&report_for(false));
        assert!(body.contains("no earlier conversation: this is a new task"));
        assert!(!body.contains("earlier messages from this task"));
    }

    /// C1-11: manual relay is user-transmitted, not automatic.
    #[test]
    fn the_manual_relay_is_not_described_as_automatic_transmission() {
        let mut report = report();
        report.provider_id = "manual".into();
        report.provider = "the manual relay".into();
        let (title, body) = compose(&report);
        assert!(title.contains("Copy project context"));
        assert!(body.contains("copied into the manual relay text"));
        assert!(body.contains("not transmit them automatically"));
        assert!(body.contains("not transmitted automatically"));
        assert!(!body.contains("will be sent as plain text"));
    }

    #[test]
    fn a_missing_parent_handle_fails_closed() {
        let error = require_parent_handle::<()>(Err(())).unwrap_err();
        assert!(error.contains("could not be identified"));
        assert!(require_parent_handle(Ok(())).is_ok());
    }

    #[test]
    fn the_windows_default_button_is_the_negative_answer() {
        assert_eq!(DEFAULT_BUTTON, BUTTON_DONT_SEND);
        assert_ne!(DEFAULT_BUTTON, BUTTON_SEND);
    }

    #[test]
    fn the_body_is_bounded_even_for_a_huge_list() {
        let mut report = report();
        report.files = (0..MAX_ROWS)
            .map(|_| Row {
                path: format!("src/{}.rs", "x".repeat(200)),
                start_line: 1,
                end_line: 2,
                bytes: 10,
            })
            .collect();
        report.total_files = 5_000;
        let (_, body) = compose(&report);
        assert!(
            body.len() < 20_000,
            "dialog text stays well inside the OS limit: {}",
            body.len()
        );
    }

    #[tokio::test(start_paused = true)]
    async fn a_confirmation_that_never_answers_times_out() {
        let never = std::future::pending::<Result<bool, String>>();
        let result = wait_for_native_with(Duration::from_secs(60), never).await;
        assert!(result.is_err());
        assert!(result.unwrap_err().contains("timed out"));
    }

    #[tokio::test]
    async fn a_native_dialog_error_denies_consent() {
        let result = wait_for_native_with(Duration::from_secs(1), async {
            Err::<bool, String>("the native dialog could not be shown".into())
        })
        .await;
        assert!(result.is_err());
        assert!(result.unwrap_err().contains("could not be shown"));
    }

    #[tokio::test(start_paused = true)]
    async fn a_late_answer_is_still_just_a_bool_after_timeout() {
        let (tx, rx) = tokio::sync::oneshot::channel::<Result<bool, String>>();
        let waiting = wait_for_native_with(Duration::from_millis(10), async move {
            rx.await.map_err(|_| "cancelled".to_string())?
        });
        let result = waiting.await;
        assert!(result.is_err());
        // The dialog may still finish later; nothing consumes this value.
        tx.send(Ok(true)).ok();
    }
}
