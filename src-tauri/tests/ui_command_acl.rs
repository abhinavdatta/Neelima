//! 3R-2 follow-up — ACL coverage.
//!
//! `ui_boot` shipped registered but ungranted, and nothing failed until the
//! native acceptance run called it. Tauri enforces capabilities at runtime, so
//! a missing grant is invisible to `cargo build`/`cargo test`; this test makes
//! it visible before a launch.
//!
//! It is deliberately source-text based: the command list lives in
//! `tauri::generate_handler!` and the grants live in `permissions/*.toml` +
//! `capabilities/*.json`. Parsing those three files keeps the test independent
//! of a running Tauri app, and it fails loudly (with the offending names) when
//! a command is registered without a grant.

use std::collections::{BTreeSet, HashMap};
use std::fs;
use std::path::{Path, PathBuf};

fn repo_root() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .parent()
        .expect("src-tauri has a parent")
        .to_path_buf()
}

fn read(rel: &str) -> String {
    let path = repo_root().join(rel);
    fs::read_to_string(&path).unwrap_or_else(|e| panic!("cannot read {}: {e}", path.display()))
}

/// Command names registered with `tauri::generate_handler![...]`.
fn registered_commands(lib_rs: &str) -> Vec<String> {
    let marker = "tauri::generate_handler![";
    let start = lib_rs
        .find(marker)
        .expect("lib.rs registers commands with tauri::generate_handler!")
        + marker.len();
    let rest = &lib_rs[start..];
    let end = rest.find("])").expect("generate_handler! list is closed");
    rest[..end]
        .split(',')
        .map(str::trim)
        .filter(|entry| !entry.is_empty() && !entry.starts_with("//"))
        .map(|entry| {
            entry
                .rsplit("::")
                .next()
                .unwrap_or(entry)
                .trim()
                .to_string()
        })
        .collect()
}

/// `identifier -> allowed command names` from every permission file.
fn permission_commands(dir: &Path, out: &mut HashMap<String, BTreeSet<String>>) {
    let entries =
        fs::read_dir(dir).unwrap_or_else(|e| panic!("cannot list {}: {e}", dir.display()));
    for entry in entries.flatten() {
        let path = entry.path();
        if path.is_dir() {
            permission_commands(&path, out);
            continue;
        }
        if path.extension().and_then(|e| e.to_str()) != Some("toml") {
            continue;
        }
        let text = fs::read_to_string(&path).unwrap_or_default();
        let mut current: Option<String> = None;
        let mut in_allow = false;
        for line in text.lines() {
            let trimmed = line.trim();
            if let Some(rest) = trimmed.strip_prefix("identifier = ") {
                current = Some(rest.trim().trim_matches('"').to_string());
                in_allow = false;
                continue;
            }
            if trimmed.starts_with("commands.allow") {
                in_allow = true;
            }
            if in_allow {
                // Quoted names on this line; odd indices are the quoted text.
                for name in trimmed.split('"').skip(1).step_by(2) {
                    if name.is_empty() {
                        continue;
                    }
                    if let Some(id) = current.as_deref() {
                        out.entry(id.to_string())
                            .or_default()
                            .insert(name.to_string());
                    }
                }
                if trimmed.contains(']') {
                    in_allow = false;
                }
            } else if trimmed.contains("commands.deny") && current.is_some() {
                // A deny list in the same permission is not a grant; nothing to add.
            }
        }
    }
}

fn capability_commands(
    capability_path: &Path,
    permissions: &HashMap<String, BTreeSet<String>>,
) -> (Vec<String>, BTreeSet<String>) {
    let text = fs::read_to_string(capability_path)
        .unwrap_or_else(|e| panic!("cannot read {}: {e}", capability_path.display()));
    let json: serde_json::Value = serde_json::from_str(&text)
        .unwrap_or_else(|e| panic!("{} is not valid JSON: {e}", capability_path.display()));
    let webviews: Vec<String> = json["webviews"]
        .as_array()
        .map(|items| {
            items
                .iter()
                .filter_map(|v| v.as_str().map(str::to_string))
                .collect()
        })
        .unwrap_or_default();
    let mut granted = BTreeSet::new();
    if let Some(list) = json["permissions"].as_array() {
        for id in list.iter().filter_map(|v| v.as_str()) {
            if let Some(commands) = permissions.get(id) {
                granted.extend(commands.iter().cloned());
            }
        }
    }
    (webviews, granted)
}

/// Commands a real webview deliberately never calls, with the reason.
fn intentional_exclusions() -> HashMap<&'static str, &'static str> {
    HashMap::from([(
        "native_host_pipe_path",
        "reports the native-messaging pipe path over the extension's stdio host; no webview invokes it",
    )])
}

/// Command names invoked from the UI's single typed wrapper.
fn ui_invoked_commands(tauri_ts: &str) -> BTreeSet<String> {
    let mut names = BTreeSet::new();
    for (index, _) in tauri_ts.match_indices("invoke") {
        let rest = &tauri_ts[index..];
        // Find the command string of this invocation: the first quoted token
        // after `invoke` that looks like a command (`ui_*`, `browser_bridge_*`,
        // `lb_bridge`). Generic type arguments sit between `invoke<...>`.
        if let Some(open) = rest.find('(') {
            let call = &rest[open..];
            for candidate in call.split('"').skip(1).step_by(2) {
                if candidate.starts_with("ui_")
                    || candidate.starts_with("browser_bridge_")
                    || candidate == "lb_bridge"
                {
                    names.insert(candidate.to_string());
                    break;
                }
            }
        }
    }
    names
}

#[test]
fn every_registered_command_is_granted_to_a_real_capability() {
    let registered = registered_commands(&read("src-tauri/src/lib.rs"));
    assert!(
        registered.len() > 20,
        "parsed only {} registered commands — the generate_handler! parse likely broke",
        registered.len()
    );

    let mut permissions = HashMap::new();
    permission_commands(
        &repo_root().join("src-tauri").join("permissions"),
        &mut permissions,
    );

    let capabilities_dir = repo_root().join("src-tauri").join("capabilities");
    let mut granted_by_any = BTreeSet::new();
    let mut granted_to_ui = BTreeSet::new();
    for entry in fs::read_dir(&capabilities_dir)
        .expect("capabilities dir")
        .flatten()
    {
        let path = entry.path();
        if path.extension().and_then(|e| e.to_str()) != Some("json") {
            continue;
        }
        let (webviews, granted) = capability_commands(&path, &permissions);
        granted_by_any.extend(granted.iter().cloned());
        if webviews.iter().any(|w| w == "ui") {
            granted_to_ui.extend(granted);
        }
    }
    assert!(
        granted_to_ui.contains("ui_boot"),
        "the ui capability must grant ui_boot"
    );

    let exclusions = intentional_exclusions();
    let mut ungranted = Vec::new();
    for command in &registered {
        if exclusions.contains_key(command.as_str()) {
            continue;
        }
        if !granted_by_any.contains(command) {
            ungranted.push(command.clone());
        }
    }
    assert!(
        ungranted.is_empty(),
        "registered commands with no ACL grant in any capability: {ungranted:?}. \
         Add them to a permission in src-tauri/permissions and reference it from a capability."
    );

    let missing_from_ui: Vec<String> = ui_invoked_commands(&read("ui/src/tauri.ts"))
        .into_iter()
        .filter(|command| registered.contains(command) && !granted_to_ui.contains(command))
        .collect();
    assert!(
        missing_from_ui.is_empty(),
        "commands the UI invokes but the ui webview cannot call: {missing_from_ui:?}"
    );

    let ui_commands: Vec<String> = registered
        .iter()
        .filter(|command| command.starts_with("ui_"))
        .cloned()
        .collect();
    let ui_ungranted: Vec<String> = ui_commands
        .into_iter()
        .filter(|command| !granted_to_ui.contains(command))
        .collect();
    assert!(
        ui_ungranted.is_empty(),
        "ui_* commands not granted to the ui webview: {ui_ungranted:?}"
    );

    // Every exclusion must still be a real command: a stale exclusion would
    // silently hide a future ungranted command with the same name.
    for command in exclusions.keys() {
        assert!(
            registered.iter().any(|r| r == command),
            "exclusion {command} is no longer a registered command; remove it"
        );
    }
}

#[test]
fn ui_wrapper_parses_its_command_surface() {
    // Guards the parser above: if tauri.ts stops using `invoke`, the UI test
    // would vacuously pass.
    let invoked = ui_invoked_commands(&read("ui/src/tauri.ts"));
    assert!(
        invoked.len() > 40,
        "parsed only {} UI invocations — tauri.ts changed shape",
        invoked.len()
    );
    assert!(invoked.contains("ui_boot"));
    assert!(invoked.contains("browser_bridge_decide"));
}

/// Extracts a function's parameter list from source text (up to the opening
/// body brace), so the boundary can be checked without invoking Tauri.
fn function_parameters<'a>(source: &'a str, name: &str) -> &'a str {
    let marker = format!("fn {name}");
    let start = source
        .find(&marker)
        .unwrap_or_else(|| panic!("missing function {name}"));
    let rest = &source[start + marker.len()..];
    let end = rest.find('{').unwrap_or(rest.len());
    &rest[..end]
}

/// Extracts one function's source from its `fn` marker to the next item, so an
/// implementation-shape assertion cannot accidentally match a different
/// function in the same file.
fn function_source<'a>(source: &'a str, name: &str) -> &'a str {
    let marker = format!("fn {name}");
    let start = source
        .find(&marker)
        .unwrap_or_else(|| panic!("missing function {name}"));
    let rest = &source[start..];
    let end = ["\n#[", "\npub fn ", "\nfn "]
        .iter()
        .filter_map(|marker| rest[2..].find(marker))
        .min()
        .map(|offset| offset + 2)
        .unwrap_or(rest.len());
    &rest[..end]
}

#[test]
fn authoring_consent_keeps_the_client_id_and_transmission_boundaries() {
    let ui = read("src-tauri/src/ui.rs");
    let authoring = read("src-tauri/src/skill_author.rs");

    let start = function_parameters(&ui, "ui_skill_author_start");
    assert!(
        !start.contains("request_id"),
        "ui_skill_author_start must not accept a client-supplied request ID: {start}"
    );

    // Preparation is pure: no webview, relay or app handle means the web branch
    // has no capability to construct a provider or transmit anything.
    let prepare = function_parameters(&authoring, "prepare_web_consent");
    for forbidden in [
        "AppHandle",
        "Webview",
        "RelaySlot",
        "WebviewState",
        "State<",
    ] {
        assert!(
            !prepare.contains(forbidden),
            "prepare_web_consent must not expose {forbidden}: {prepare}"
        );
    }

    let registered = read("src-tauri/src/lib.rs");
    assert!(registered.contains("ui::ui_skill_author_acknowledge"));
    assert!(registered.contains("ui::ui_skill_author_confirm"));
    let granted = read("src-tauri/permissions/app.toml");
    assert!(granted.contains("\"ui_skill_author_acknowledge\""));
    assert!(granted.contains("\"ui_skill_author_confirm\""));
    let confirm = function_source(&ui, "ui_skill_author_confirm");
    let confirm_params = function_parameters(&ui, "ui_skill_author_confirm");
    for forbidden in ["provider_id", "prompt", "description", "url", "adapter_id"] {
        assert!(
            !confirm_params.contains(forbidden),
            "confirm must be bound to the consent snapshot, not a caller-supplied {forbidden}"
        );
    }
    assert!(
        confirm.contains("settings.with_locked("),
        "confirm must validate and consume under one settings snapshot"
    );
    assert!(
        confirm.contains("session.inner().locked("),
        "confirm must take the mode lock before validating and consuming"
    );
    assert!(
        confirm.contains("skill_author::authorize_web_consent_locked("),
        "confirm must use the atomic authorization helper"
    );
    for forbidden in [
        "skill_author::validate_consent(",
        "authoring.finish_consent(",
        "session.get()",
        "invalidate_pending_consent(",
    ] {
        assert!(
            !confirm.contains(forbidden),
            "ui_skill_author_confirm must not split the atomic confirmation: {forbidden}"
        );
    }
}

/// The reported 3S-4b-1 race: `start` read the mode, a transition set Study
/// and found the slot empty, then `start` installed consent under the stale
/// Coding value. The check-and-reserve and the transition-and-invalidate must
/// each be one critical section over the shared mode lock.
#[test]
fn mode_transition_and_web_consent_reservation_share_one_critical_section() {
    let ui = read("src-tauri/src/ui.rs");
    let authoring = read("src-tauri/src/skill_author.rs");

    let start = function_source(&ui, "ui_skill_author_start");
    assert!(
        start.contains("skill_author::reserve_web_consent("),
        "the web branch must reserve through the atomic helper"
    );
    assert!(
        !start.contains("authoring.begin_consent("),
        "a direct begin_consent lets a mode change land between the check and the insert"
    );

    let mode_set = function_source(&ui, "ui_mode_session_set");
    assert!(
        mode_set.contains("skill_author::apply_session_mode("),
        "the transition must invalidate pending consent inside the mode critical section"
    );
    for forbidden in ["session.set(", "invalidate_pending_consent("] {
        assert!(
            !mode_set.contains(forbidden),
            "ui_mode_session_set must not change the mode outside the atomic helper: {forbidden}"
        );
    }

    let reserve = function_source(&authoring, "reserve_web_consent");
    assert!(
        reserve.contains("session.locked("),
        "reserve_web_consent must hold the mode lock"
    );
    assert!(reserve.contains("require_coding_mode"));
    assert!(reserve.contains("begin_consent("));

    let apply = function_source(&authoring, "apply_session_mode");
    assert!(
        apply.contains("session.locked("),
        "apply_session_mode must hold the mode lock"
    );
    assert!(apply.contains("invalidate_consent("));

    // Confirmation must check the mode, validate the configuration and consume
    // the consent inside one mode critical section, with the deadline enforced
    // by the slot operation itself.
    let authorize = function_source(&authoring, "authorize_web_consent_locked");
    assert!(authorize.contains("authorize_with("));
    assert!(authorize.contains("invalidate_consent("));
    let wrapper = function_source(&authoring, "authorize_web_consent");
    assert!(wrapper.contains("session.locked("));
    assert!(wrapper.contains("authorize_web_consent_locked("));
    assert!(
        authoring.contains("deadline <= now"),
        "atomic consent validation must reject an elapsed deadline"
    );
}

/// 3S-4b-2: the only prompt submission sits behind an approved gate, uses the
/// snapshotted prompt, and runs on a silent provider so no normal Chat request
/// or task entry is created.
/// 3S-4b-2 micro-cleanup: shared-webview cleanup must happen only through the
/// ownership-protected release, and the new-chat attempt must be ownership
/// checked immediately before it can mount or click.
#[test]
fn web_authoring_cleanup_is_ownership_only() {
    let authoring = read("src-tauri/src/skill_author.rs");
    let execution = function_source(&authoring, "run_web");

    assert!(
        !execution.contains("hide_if_any("),
        "run_web must not hide the shared pane directly: cleanup belongs to release_webview"
    );
    assert!(
        execution.contains("release_webview("),
        "the new-chat failure path must release through the ownership-checked helper"
    );
    assert_eq!(
        authoring.matches("hide_if_any(").count(),
        1,
        "only the local/manual terminal helper may hide the pane"
    );
    assert!(
        function_source(&authoring, "finish_with").contains("hide_if_any("),
        "the local/manual terminal helper keeps its existing hide"
    );

    let check = execution
        .find("may_attempt_new_chat(")
        .expect("the new-chat attempt must be ownership checked");
    let attempt = execution
        .find("start_new_chat()")
        .expect("the run still attempts the declared new chat");
    assert!(
        check < attempt,
        "the ownership check must precede start_new_chat"
    );
    let helper = function_source(&authoring, "may_attempt_new_chat");
    assert!(helper.contains("is_current("));
    assert!(helper.contains("is_owned_by("));
}

#[test]
fn web_authoring_submission_is_gated_and_silent() {
    let ui = read("src-tauri/src/ui.rs");
    let authoring = read("src-tauri/src/skill_author.rs");
    let webprov = read("src-tauri/src/webprov.rs");

    let confirm = function_source(&ui, "ui_skill_author_confirm");
    let approval = confirm
        .find("authorize_web_consent_locked(")
        .expect("confirm authorizes through the atomic helper");
    let build = confirm
        .find("WebProvider::new_authoring(")
        .expect("confirm builds the silent authoring provider");
    let run = confirm
        .find("skill_author::run_web(")
        .expect("confirm starts the web execution");
    assert!(
        approval < build && build < run,
        "confirm must authorize before it builds the provider or starts execution"
    );
    assert!(
        !confirm.contains("\"transmitted\": false"),
        "3S-4b-2 transmits, so the authorization-only receipt must be gone"
    );
    assert!(
        confirm.contains("cancel_signal("),
        "an authorized run must be cancellable before execution starts"
    );

    let execution = function_source(&authoring, "run_web");
    let cancel_check = execution
        .find("slot.is_current(&request_id)")
        .expect("execution refuses a request it no longer owns");
    let first_gate = execution
        .find("gate_web_execution(")
        .expect("execution gates before touching the page");
    let new_chat = execution
        .find("start_new_chat()")
        .expect("execution attempts the declared new chat");
    let last_gate = execution
        .rfind("gate_web_execution(")
        .expect("execution revalidates");
    let send = execution
        .find(".send(")
        .expect("execution submits through the provider");
    assert!(
        cancel_check < first_gate && first_gate < new_chat,
        "the ownership and gate checks must precede any page interaction"
    );
    assert!(
        last_gate > new_chat && last_gate < send,
        "the configuration and mode are revalidated immediately before submit"
    );
    assert!(
        execution.contains("&consent.snapshot.prompt"),
        "submission must use the exact approved prompt"
    );
    assert!(
        execution.contains("EXECUTION_TIMEOUT"),
        "one execution deadline must cover the run"
    );
    // 3S-4b-2 post-audit: shared webview cleanup is ownership-conditional, so
    // it lives in `release_webview`, not in an unconditional terminal handler.
    assert!(
        execution.contains("claim_webview(") && execution.contains("release_webview("),
        "the run must claim and release the webview lease"
    );
    let finish = function_source(&authoring, "finish_web");
    assert!(
        finish.contains("release_webview("),
        "terminal cleanup must go through the ownership-checked release"
    );
    assert!(
        !finish.contains("task_active"),
        "finish_web must not clear the shared busy flag directly: {finish}"
    );

    // 3S-4b-2 post-audit: the submission-start decision is attached to the
    // provider before the send and taken inside it, immediately before the page
    // submit RPC.
    let guard_attach = execution
        .find("submission_guard(")
        .expect("the run must attach a submission guard");
    assert!(
        guard_attach < send,
        "the guard must be attached before the send"
    );
    let commit = function_source(&webprov, "commit_submission");
    assert!(
        commit.contains("guard()") && commit.contains("NotAuthorized"),
        "a refused submission-start must map to NotAuthorized"
    );
    let send_inner = function_source(&webprov, "send_inner");
    let commit_call = send_inner
        .find("commit_submission(")
        .expect("send_inner must take the submission-start decision");
    let submit_rpc = send_inner
        .find("\"send_message\"")
        .expect("send_inner must call the page submit RPC");
    assert!(
        commit_call < submit_rpc,
        "the submission decision must precede the page submit RPC"
    );

    let begin = function_source(&authoring, "begin_submission");
    assert!(begin.contains("session.locked("));
    assert!(begin.contains("require_coding_mode"));
    assert!(begin.contains("while_owned_by("));
    assert!(begin.contains("AuthoringPhase::Submitting"));

    let cancel = function_source(&ui, "ui_skill_author_cancel");
    assert!(
        cancel.contains("release_webview("),
        "cancel must revoke the webview lease synchronously"
    );
    assert!(
        cancel.contains("committed"),
        "cancel must report whether the submission had already started"
    );
    assert!(
        confirm.contains("\"status\": \"started\"") && !confirm.contains("\"transmitted\""),
        "confirm must report the actual started response"
    );

    let emit_state = function_source(&webprov, "emit_state");
    assert!(
        emit_state.contains("if self.silent"),
        "a silent provider must not create a normal request-registry entry"
    );
    let new_authoring = function_source(&webprov, "new_authoring");
    assert!(
        new_authoring.contains("silent: true"),
        "the authoring provider must be constructed silent"
    );
    let normal = function_source(&ui, "build_provider");
    assert!(
        normal.contains("silent: false"),
        "normal Chat web providers must stay on the normal lifecycle"
    );
}
