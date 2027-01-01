//! Neelima — local-first agentic coding app.
//!
//! Network policy (enforced by construction): this Rust binary contacts only
//! localhost model servers (Ollama/LM Studio), the official HTTPS API of an
//! API provider the user explicitly configured with a key, GitHub for
//! marketplace skills and the user-triggered update check in About, and the
//! pages the user loads inside the provider webview. No telemetry, no
//! Neelima accounts, no automatic update checks.

use std::sync::Arc;

use tauri::{Emitter, LogicalPosition, LogicalSize, Manager, WebviewBuilder, WebviewUrl};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut, ShortcutState};

pub mod action;
pub mod adapters;
pub mod agent;
pub mod ai_language;
pub mod aiq_repair;
pub mod aiq_verify;
pub mod api_providers;
pub mod app_log;
pub mod bridge;
pub mod browser_bridge;
pub mod checkpoints;
pub mod cloud;
pub mod commands_data;
pub mod confirm;
pub mod context;
pub mod datacontrols;
pub mod diag_dedupe;
pub mod capability_registry;
pub mod context_manager;
pub mod delivery;
pub mod exec;
pub mod history;
pub mod language_packs;
pub mod live_coding;
pub mod native_host;
pub mod outbound;
pub mod preview;
pub mod procspawn;
pub mod protocol;
pub mod popup;
pub mod providers;
pub mod request;
pub mod sec;
pub mod session_mode;
pub mod settings;
pub mod screenshot;
pub mod skill_author;
pub mod skills;
pub mod sound;
pub mod startup;
pub mod study_request;
pub mod terminal;
pub mod update_check;
pub mod verification;
// Tauri's `mobile` cfg is set only for Android/iOS app targets; keep desktop
// process monitoring out of those binaries and their command handler.
#[cfg(not(mobile))]
pub mod task_manager;
pub mod tools;
pub mod translation;
pub mod ui;
pub mod usage;
pub mod webprov;
pub mod workspace;
pub mod wallpaper_color;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
/// The folder-picker dialog plugin. TEST BUILDS ONLY get a no-op stand-in:
/// the lib unit-test binary links this whole crate, and the dialog plugin's
/// rfd chain imports `TaskDialogIndirect` from comctl32 v6. Cargo does not
/// apply manifest workarounds to lib UNIT-test targets (only integration
/// tests), so the test exe would abort at load with 0xc0000139 — while a
/// manifest could not be added to BINS either (tauri-build's resource.lib
/// already embeds one → CVT1100). Dialogs never execute inside unit tests;
/// production builds are completely unchanged.
#[cfg(not(test))]
fn dialog_plugin() -> tauri::plugin::TauriPlugin<tauri::Wry> {
    tauri_plugin_dialog::init()
}

#[cfg(test)]
fn dialog_plugin() -> tauri::plugin::TauriPlugin<tauri::Wry> {
    tauri::plugin::Builder::<tauri::Wry, ()>::new("dialog").build()
}

/// Localization Phase 2: .nelanguage packs handed over by the operating
/// system (double-click / Open With). Installed immediately through the same
/// validated installer as the in-app flow; the result is queued for the
/// Languages page (drained by ui_language_pack_pending) and broadcast on the
/// "nelanguage-installed" event for the case where that page is already open.
pub struct PendingPacks(pub std::sync::Mutex<Vec<serde_json::Value>>);

fn forward_nelanguage_paths(app: &tauri::AppHandle, paths: &[String]) {
    if paths.is_empty() {
        return;
    }
    let Ok(root) = app.path().app_config_dir() else {
        return;
    };
    for path in paths {
        if !path.to_lowercase().ends_with(".nelanguage") {
            continue;
        }
        let payload = match crate::language_packs::install_from_path_at(&root, std::path::Path::new(path)) {
            Ok(manifest) => serde_json::json!({ "ok": true, "manifest": manifest, "path": path }),
            Err(error) => serde_json::json!({ "ok": false, "error": error, "path": path }),
        };
        if let Some(state) = app.try_state::<PendingPacks>() {
            if let Ok(mut queue) = state.0.lock() {
                queue.push(payload.clone());
            }
        }
        let _ = app.emit("nelanguage-installed", payload);
    }
}

pub fn run() {
    app_log::install_panic_hook();
    let app = tauri::Builder::default()
        // F2: a second instance must not fight over the global hotkey — make
        // single-instance the FIRST plugin so it wins the race.
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            let pack_args: Vec<String> = _args.iter().cloned().collect();
            forward_nelanguage_paths(app, &pack_args);
            if app
                .try_state::<startup::StartupLifecycle>()
                .is_some_and(|state| state.snapshot().phase == startup::StartupPhase::ShuttingDown)
            {
                return;
            }
            if let Some(splash) = app.get_webview_window("splash") {
                let _ = splash.show();
                let _ = splash.set_focus();
            } else if let Some(win) = app.get_window("main") {
                let ready = app
                    .try_state::<startup::StartupLifecycle>()
                    .map(|state| state.snapshot().handoff_complete)
                    .unwrap_or(true);
                if ready {
                    let _ = win.show();
                    let _ = win.set_focus();
                }
            }
        }))
        .plugin(dialog_plugin())
        .plugin(tauri_plugin_opener::init())
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(|app, shortcut, event| {
                    if event.state() == ShortcutState::Pressed {
                        emergency_stop(app);
                    }
                    let _ = shortcut;
                })
                .build(),
        )
        // A6: inject the provider-page window.open interception on every
        // provider page load. The engine-level new-window handler stays
        // deny-all; this turns an OAuth sign-in popup into a managed one.
        .on_page_load(|webview, _payload| {
            if webview.label() == webprov::PROVIDER_LABEL {
                let _ = webview.eval(include_str!("popup_intercept.js").to_string());
            }
        })
        .invoke_handler(tauri::generate_handler![
            popup::ui_open_signin_popup,
            ui::ui_pick_workspace,
            ui::ui_workspace_add,
            ui::ui_workspace_list,            ui::ui_workspace_use,
            ui::ui_workspace_remove,
            ui::ui_workspace_rename,
            ui::ui_workspace_open_in_explorer,
            ui::ui_tree,
            ui::ui_file_preview,
            ui::ui_file_text,
            ui::ui_file_rename,
            ui::ui_file_save,
            ui::ui_boot,
            ui::ui_startup_status,
            ui::ui_startup_handoff,
            ui::ui_settings_get,
            ui::ui_settings_set,
            ui::ui_mode_set_last,
            ui::ui_mode_session_set,
            ui::ui_adapters_list,
            ui::ui_adapters_open_folder,
            ui::ui_adapter_start_inspector,
            ui::ui_adapter_capture,
            ui::ui_adapter_finish_inspector,
            ui::ui_providers_login,
            ui::ui_provider_resume_verification,
            ui::ui_providers_close,
            ui::ui_provider_clear_session,
            ui::ui_providers_list,
            ui::ui_api_providers_list,
            ui::ui_api_provider_save,
            ui::ui_api_provider_validate,
            ui::ui_api_provider_test,
            ui::ui_api_provider_models,
            ui::ui_api_provider_set_default,
            ui::ui_api_provider_remove,
            ui::ui_models_local,
            ui::ui_catalogue,
            ui::ui_refresh_providers,
            ui::ui_probe_model,
            ui::ui_context_preview,
            ui::ui_context_confirm,
            ui::ui_task_start,
            ui::ui_task_stop,
            ui::ui_task_continue,
            ui::ui_approve,
            ui::ui_relay_reply,
            ui::ui_study_ask,
            ui::ui_translate,
            ui::ui_translate_cancel,
            ui::ui_translation_cache_clear,
            ui::ui_translation_probe,
            ui::ui_language_pack_install,
            ui::ui_language_packs_list,
            ui::ui_language_pack_read,
            ui::ui_language_pack_remove,
            ui::ui_language_pack_export,
            ui::ui_language_pack_pending,
            ui::ui_study_stop,
            ui::ui_webview_mode,
            ui::ui_webview_rect,
            ui::ui_sync_viewport,
            ui::ui_terminal_create,
            ui::ui_terminal_write,
            ui::ui_terminal_resize,
            ui::ui_terminal_kill,
            #[cfg(not(mobile))]
            ui::ui_task_manager_snapshot,
            ui::ui_diagnostics_log,
            ui::ui_diagnostics_read,
            ui::ui_diagnostics_report,
            ui::ui_delivery_timelines,
            ui::aiq_capability_get,
            ui::aiq_capability_set,
            ui::aiq_capability_list,
            ui::aiq_capability_note_models,
            ui::aiq_context_plan,
            ui::aiq_context_summary_preview,
            aiq_repair::aiq_repair_propose,
            aiq_repair::aiq_repair_approve,
            aiq_repair::aiq_repair_decline,
            aiq_repair::aiq_repair_outcome_from_verification,
                        aiq_verify::aiq_verification_start,
            aiq_verify::aiq_verification_cancel,
            aiq_verify::aiq_verification_history,
                        usage::usage_summary,
            usage::aiq_pricing_set,
            usage::aiq_pricing_list,
            ui::ui_issue_reporter_open,
            ui::ui_checkpoint_list,
            ui::ui_checkpoint_create,
            ui::ui_checkpoint_restore_preview,
            ui::ui_checkpoint_restore,
            ui::ui_history_tasks,
            ui::ui_history_open,
            ui::ui_history_open_conversation,
            ui::ui_history_search_transcripts,
            ui::ui_search_tasks,
            ui::ui_diff_get,
            ui::ui_task_rename,
            ui::ui_task_delete,
            ui::ui_app_info,
            update_check::ui_update_check,
            verification::ui_verification_report,
            verification::ui_verification_history,
            live_coding::ui_live_code_start,
            live_coding::ui_live_code_stop,
            ui::ui_wallpaper_color,
            ui::ui_skills_list,
            ui::ui_skill_preview,
            ui::ui_skill_install,
            ui::ui_skill_set_enabled,
            ui::ui_skill_uninstall,
            ui::ui_skill_reveal,
            ui::ui_skill_update_preview,
            ui::ui_skill_detach,
            ui::ui_skill_read,
            ui::ui_skill_local_create,
            ui::ui_skill_local_save,
            ui::ui_skill_local_files,
            ui::ui_skill_file_read,
            ui::ui_skill_author_start,
            ui::ui_skill_author_acknowledge,
            ui::ui_skill_author_confirm,
            ui::ui_skill_author_cancel,
            ui::ui_skill_author_reply,
            ui::ui_open_github,
            ui::ui_sound_effects_list,
            ui::ui_sound_effect_data,
            ui::ui_sound_effects_open_folder,
            ui::ui_provider_diagnose,
            ui::ui_request_log,
            ui::ui_capture_reply,
            ui::ui_provider_probe,
            screenshot::ui_screenshot_save,
            commands_data::ui_data_overview,
            commands_data::ui_data_pick_save_path,
            commands_data::ui_data_pick_open_path,
            commands_data::ui_data_export,
            commands_data::ui_data_import_preview,
            commands_data::ui_data_import_commit,
            commands_data::ui_data_archives_list,
            commands_data::ui_data_archive_delete,
            commands_data::ui_data_archive_reveal,
            commands_data::ui_data_delete_conversations,
            commands_data::ui_data_wipe_conversations,
            commands_data::ui_data_deletion_history,
            commands_data::ui_data_logs_info,
            commands_data::ui_data_logs_delete,
            commands_data::ui_data_cloud_exports_index,
            commands_data::ui_attachment_index,
            commands_data::ui_attachment_store,
            commands_data::ui_cloud_connections,
            commands_data::ui_cloud_connect,
            commands_data::ui_cloud_connect_onedrive_start,
            commands_data::ui_cloud_connect_onedrive_finish,
            commands_data::ui_cloud_disconnect,
            commands_data::ui_cloud_list_exports,
            commands_data::ui_cloud_upload_export,
            commands_data::ui_cloud_download_export,
            commands_data::ui_cloud_delete_export,
            commands_data::ui_cloud_revoke_share,
            commands_data::ui_cloud_import_from_url,
            commands_data::ui_link_preview,
            commands_data::ui_open_provider_page,
            bridge::lb_bridge,
            browser_bridge::browser_bridge_propose,
            browser_bridge::browser_bridge_decide,
            native_host::native_host_pipe_path,
        ])
        .setup(|app| {
            let handle = app.handle().clone();

            app.manage(PendingPacks(std::sync::Mutex::new(Vec::new())));

            // First-instance OS handoff: .nelanguage paths on the command
            // line (double-click / Open With on a fresh launch). Deferred so
            // the main window exists before the result event flies.
            {
                let handle = handle.clone();
                std::thread::spawn(move || {
                    std::thread::sleep(std::time::Duration::from_millis(1500));
                    let args: Vec<String> = std::env::args().skip(1).collect();
                    forward_nelanguage_paths(&handle, &args);
                });
            }

            // Present the only visible surface before synchronous setup work.
            // The splash uses the system palette until the saved setting has
            // loaded; ui_startup_status then supplies the authoritative theme.
            let startup = startup::StartupLifecycle::new();
            app.manage(startup);
            let splash = tauri::WebviewWindowBuilder::new(
                &handle,
                "splash",
                WebviewUrl::App("splash.html".into()),
            )
            .title("Neelima")
            .inner_size(440.0, 300.0)
            .min_inner_size(440.0, 300.0)
            .max_inner_size(440.0, 300.0)
            .resizable(false)
            .decorations(false)
            .always_on_top(true)
            .center()
            .build()
            .map_err(|e| e.to_string())?;
            let startup_handle = handle.clone();
            splash.on_window_event(move |event| {
                if matches!(event, tauri::WindowEvent::CloseRequested { .. }) {
                    if let Some(state) = startup_handle.try_state::<startup::StartupLifecycle>() {
                        if !state.snapshot().handoff_complete && state.begin_shutdown() {
                            if let Some(term) = startup_handle.try_state::<terminal::TermState>() {
                                term.kill_all();
                            }
                            startup_handle.exit(0);
                        }
                    }
                } else if let tauri::WindowEvent::Destroyed = event {
                    if let Some(state) = startup_handle.try_state::<startup::StartupLifecycle>() {
                        if !state.snapshot().handoff_complete && state.begin_shutdown() {
                            if let Some(term) = startup_handle.try_state::<terminal::TermState>() {
                                term.kill_all();
                            }
                            startup_handle.exit(0);
                        }
                    }
                }
            });

            // ---- config / data dirs ----
            let native_setup = (|| -> Result<(std::path::PathBuf, std::path::PathBuf, settings::SettingsStore), String> {
                let config_dir = handle.path().app_config_dir().map_err(|e| e.to_string())?;
                let data_dir = handle.path().app_data_dir().map_err(|e| e.to_string())?;
                std::fs::create_dir_all(&config_dir).map_err(|e| e.to_string())?;
                std::fs::create_dir_all(&data_dir).map_err(|e| e.to_string())?;
                app_log::init(&data_dir)?;
                let settings = settings::SettingsStore::load(&config_dir)?;
                // Log retention: mirror the saved preference into the expiry
                // timer and clean up expired files right away, so the sweep
                // also runs when a session exits before the first hourly tick.
                let retention_days = settings.get().log_retention_days;
                app_log::set_retention_days(retention_days);
                match app_log::sweep_expired(retention_days) {
                    Ok(sweep) if sweep.removed_files.is_empty() && sweep.removed_lines == 0 => {}
                    Ok(sweep) => {
                        let _ = app_log::write(
                            "log-retention",
                            &format!(
                                "startup expiry removed {} file(s) and {} expired line(s), freed about {} bytes",
                                sweep.removed_files.len(),
                                sweep.removed_lines,
                                sweep.bytes_freed
                            ),
                        );
                        for error in &sweep.errors {
                            let _ = app_log::write("log-retention", error);
                        }
                    }
                    Err(error) => {
                        let _ = app_log::write(
                            "log-retention",
                            &format!("startup expiry sweep failed: {error}"),
                        );
                    }
                }
                app_log::start_retention_timer();
                Ok((config_dir, data_dir, settings))
            })();
            let (config_dir, data_dir, settings) = match native_setup {
                Ok(values) => values,
                Err(error) => {
                    report_startup(&handle, startup::StartupPhase::Failed, "Neelima could not initialize", Some(error));
                    // Keep the splash error surface alive so the user can close
                    // it and relaunch after fixing the underlying local issue.
                    return Ok(());
                }
            };

            // ---- managed state (Arc-shared with the agent task) ----
            let hotkey = settings.get().hotkey.clone();
            // Read once, before the webview exists: the theme is pre-seeded into
            // the document so the first paint is already in the saved theme.
            let boot_theme = settings.get().theme;
            // SEC-001: read once, before the listener decision below. The
            // bridge is opt-in, so a fresh install never creates a pipe/socket
            // for an arbitrary local process to connect to.
            let browser_bridge_enabled = settings.get().browser_bridge_enabled;
            if let Some(state) = handle.try_state::<startup::StartupLifecycle>() {
                let theme = serde_json::to_value(boot_theme)
                    .ok()
                    .and_then(|value| value.as_str().map(str::to_owned))
                    .unwrap_or_else(|| "dark".into());
                state.set_theme(theme);
                let _ = handle.emit_to("splash", "startup-status", state.snapshot());
            }
            report_startup(&handle, startup::StartupPhase::Initializing, "Starting background services", None);

            // Bundled sound effects: copy any missing WAVs into the user's
            // sound-effects folder on first start (or after an app update
            // that ships new sounds). Deleted or edited files are respected
            // through the seed marker; a failure never blocks startup.
            sound::seed_bundled_sounds(&handle);
            app.manage(settings);
            app.manage(session_mode::SessionModeState::default());
            app.manage(study_request::StudyRequestSlot::default());
            app.manage(ui::WorkspaceSlot::default());
            app.manage(Arc::new(bridge::BridgeHub::default()));
            app.manage(Arc::new(browser_bridge::BrowserBridgeHub::default()));
            app.manage(Arc::new(webprov::WebviewState::default()));
            // Step 2: canonical request lifecycle registry (provider-independent,
            // metadata only) shared by web, local and manual providers.
            app.manage(Arc::new(request::RequestRegistry::default()));
            // Phase A: unified action ledger — observes tool actions from the
            // agent loop and the browser bridge. Bounded, metadata-only,
            // in-memory; never an authorization input.
            app.manage(Arc::new(action::ActionLedger::default()));
            // SEC-002: single-use, provider/workspace/digest-bound consent for
            // automatic project context leaving the machine.
            app.manage(Arc::new(context::ConsentStore::default()));
            // AIQ-2: bounded, text-free delivery-timeline ring for browser-AI
            // rounds (page marks + Rust legs; p50/p95/max via the diagnostics
            // command).
            app.manage(Arc::new(delivery::DeliveryTimelineStore::default()));
            // AIQ-3A: provider capability registry (per-field provenance,
            // persisted to capability-registry.json; nothing fabricated).
            app.manage(Arc::new(capability_registry::RegistryStore::default()));
            // AIQ-5: local usage event store + versioned pricing (no
            // telemetry — the events are user-owned local data).
            app.manage(Arc::new(usage::UsageStore::default()));
            // AIQ-6: in-chat verification engine (cancel registry + record
            // persistence; reports land in the existing chat renderer).
            app.manage(Arc::new(aiq_verify::VerificationEngine::default()));
            // AIQ-7: controlled repair store (validated proposals, scoped
            // approvals, evidence-derived outcomes).
            app.manage(Arc::new(aiq_repair::RepairStore::default()));
            let history_store = Arc::new(history::HistoryStore::new(data_dir.clone()));
            match history_store.recover_running_tasks() {
                Ok((recovered, warnings)) if recovered > 0 || !warnings.is_empty() => {
                    if recovered > 0 {
                        let _ = app_log::write("history", &format!("marked {recovered} task(s) interrupted by a previous process exit; uncertain work was not resumed"));
                        // AIQ-1 Track E: surface the interruption explicitly instead
                        // of silently closing the tasks as errors. The boot gate
                        // buffers events until the UI is ready, so this toast is
                        // delivered on first paint.
                        let _ = app.handle().emit(
                            crate::agent::EVT,
                            serde_json::json!({
                                "kind": "notify",
                                "level": "warn",
                                "text": format!("{recovered} task(s) were interrupted by a previous exit and were not resumed (status: error). Review History, and restore a checkpoint if you need the earlier workspace state."),
                            }),
                        );
                    }
                    for warning in warnings {
                        let _ = app_log::write("history", &warning);
                    }
                }
                Ok(_) => {}
                Err(error) => {
                    let _ = app_log::write("history", &format!("could not fully inspect task recovery metadata: {error}"));
                }
            }
            app.manage(history_store);
            app.manage(Arc::new(providers::RelaySlot::default()));
            app.manage(agent::ActiveAgent::default());
            // AIQ-1 Track C: replay guard for duplicate task-start request IDs.
            app.manage(Arc::new(ui::RequestDedupe::default()));
            // Serializes checkpoint Git work (now on a blocking worker) and
            // makes "no task during a checkpoint" one atomic decision with
            // task start. See checkpoints::CheckpointGate.
            app.manage(Arc::new(checkpoints::CheckpointGate::default()));
            app.manage(terminal::TermState::default());
            #[cfg(not(mobile))]
            app.manage(task_manager::TaskManagerState::default());
            app.manage(Arc::new(skill_author::AuthoringSlot::default()));

            // ---- native host IPC server (for browser extension native messaging) ----
            // SEC-001: opt-in only. With the setting off (the default) no
            // listener is created at all. The handler re-checks the setting per
            // request, so switching it off also refuses traffic on a listener
            // that was started earlier in this process.
            if browser_bridge_enabled {
                native_host::start_native_host_server(handle.clone());
            } else {
                let _ = app_log::write("native_host", "browser bridge disabled; listener not started");
            }

            // ---- adapters (bundled defaults copied on first run) ----
            let adapter_dir = adapters::adapters_dir(&config_dir);
            let list = adapters::load_all(&adapter_dir).unwrap_or_default();
            app.manage(adapters::AdaptersState { list: std::sync::Mutex::new(list), dir: std::sync::Mutex::new(adapter_dir.clone()) });
            adapters::spawn_watcher(adapter_dir, handle.clone());

            report_startup(&handle, startup::StartupPhase::NativeReady, "Preparing application window", None);
            report_startup(&handle, startup::StartupPhase::MainLoading, "Opening Neelima", None);

            // ---- main window: bare window + two child webviews ----
            let window = match tauri::window::WindowBuilder::new(&handle, "main")
                .title("Neelima")
                .inner_size(1280.0, 800.0)
                .min_inner_size(900.0, 560.0)
                .decorations(false)
                .visible(false)
                .build()
            {
                Ok(window) => window,
                Err(error) => {
                    report_startup(&handle, startup::StartupPhase::Failed, "Neelima could not open its application window", Some(error.to_string()));
                    return Ok(());
                }
            };

            // UI webview fills the window; the provider webview is added later,
            // positioned exactly over the provider pane reported by the UI.
            if let Err(error) = window
                .add_child(
                    WebviewBuilder::new("ui", WebviewUrl::App("index.html".into()))
                        .initialization_script(theme_bootstrap_script(boot_theme)),
                    LogicalPosition::new(0.0, 0.0),
                    LogicalSize::new(1280.0, 800.0),
                )
            {
                let _ = window.close();
                report_startup(&handle, startup::StartupPhase::Failed, "Neelima could not load its application interface", Some(error.to_string()));
                return Ok(());
            }

            // No synchronous setup work remains. The UI owns the sole ui_boot
            // call and will reveal this window only after a usable render.

            // Emergency-stop hotkey (default Ctrl+Alt+Shift+X, user-editable).
            // F2: never fatal — a busy global shortcut must not kill the app.
            if let Err(e) = register_hotkey(&handle, &hotkey) {
                let log_error = app_log::write("hotkey", &e).err();
                let text = if let Some(log_error) = log_error {
                    format!("Emergency-stop hotkey could not be registered: {e}; file log failed: {log_error}")
                } else {
                    format!("Emergency-stop hotkey could not be registered: {e}")
                };
                let _ = handle.emit(agent::EVT, serde_json::json!({"kind": "notify", "level": "warn", "text": text }));
            }

            // Kill leftover state on window close.
            let handle2 = handle.clone();
            window.on_window_event(move |event| {
                if matches!(event, tauri::WindowEvent::CloseRequested { .. }) {
                    if let Some(state) = handle2.try_state::<startup::StartupLifecycle>() {
                        if state.snapshot().handoff_complete && state.begin_shutdown() {
                            if let Some(term) = handle2.try_state::<terminal::TermState>() {
                                term.kill_all();
                            }
                            handle2.exit(0);
                        }
                    }
                }
                if let tauri::WindowEvent::Destroyed = event {
                    let should_exit = handle2
                        .try_state::<startup::StartupLifecycle>()
                        .map(|state| state.begin_shutdown())
                        .unwrap_or(true);
                    if let Some(term) = handle2.try_state::<terminal::TermState>() {
                        term.kill_all();
                    }
                    // Some native close paths (including posted WM_CLOSE) can
                    // destroy/hide the parent HWND without delivering the
                    // normal CloseRequested path. Never leave a headless app.
                    if should_exit {
                        handle2.exit(0);
                    }
                }
                // Keep the UI child webview filling the window when maximised /
                // fullscreened; it is added at a fixed 1280x800 in setup. The
                // sync command also re-pins the position so a stale larger
                // webview can never leave centered UI (modals) overflowing the
                // visible window edge.
                if let tauri::WindowEvent::Resized(size) = event {
                    if let Some(webview) = handle2.get_webview("ui") {
                        let _ = webview.set_size(*size);
                        let _ = webview.set_position(tauri::Position::Physical(
                            tauri::PhysicalPosition::new(0, 0),
                        ));
                    }
                }
            });

            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("error while running Neelima");
    app.run(|_, event| {
        if matches!(event, tauri::RunEvent::Exit) {
            app_log::mark_clean_exit();
        }
    });
}

fn report_startup(
    app: &tauri::AppHandle,
    phase: startup::StartupPhase,
    message: &str,
    error: Option<String>,
) {
    if let Some(state) = app.try_state::<startup::StartupLifecycle>() {
        if state.update(phase, message, error) {
            let _ = app.emit_to("splash", "startup-status", state.snapshot());
        }
    }
}

/// Global emergency stop: kills every running command + terminal and halts the
/// agent loop. Wired to the user-configurable hotkey.
pub fn emergency_stop(app: &tauri::AppHandle) {
    // Lock order `ActiveAgent` -> terminal matches workspace switch/removal.
    // Taking the terminal lock first could deadlock with a switch that is
    // already holding the active-task slot while waiting to kill terminals.
    if let Some(active) = app.try_state::<agent::ActiveAgent>() {
        if let Some(shared) = active.get() {
            let _ = shared.cmd_tx.send(agent::AgentCommand::Stop);
        }
    }
    if let Some(term) = app.try_state::<terminal::TermState>() {
        term.kill_all();
    }
    let _ = app.emit(agent::EVT, serde_json::json!({"kind": "notify", "level": "warn", "text": "Emergency stop: commands killed, agent halted."}));
}

/// A1 self-check: report the state types the app manages. A command whose
/// `State<T>` does not match a managed type is silently rejected by Tauri for
/// EVERY call (that is how every RPC timed out once). `managed_types_expected`
/// is kept in sync with this list by a unit test in bridge.rs.
pub fn run_checks() -> String {
    format!("managed: {}", bridge::managed_types_expected().join(", "))
}

/// Pre-seeds the saved theme before the webview paints (3R-1 finding F2).
///
/// `index.html` carries no theme attribute and `verde.css` defines the LIGHT
/// palette on `:root`, so without this the shell paints light and only flips
/// once the startup read resolves. The value comes from the saved setting at
/// launch (not a cache), and the UI's own theme effect re-applies the same
/// value after boot; runtime theme changes still go through that effect.
///
/// `custom` is pre-seeded as dark: its palette is `--theme-*` tokens that only
/// the UI can validate and apply, so the honest options are "dark until they
/// land" or "light flash". Pure dark keeps its variant attribute.
fn theme_bootstrap_script(theme: settings::Theme) -> String {
    let saved = serde_json::to_string(&theme).unwrap_or_else(|_| "\"dark\"".to_string());
    format!(
        r#"(() => {{
  try {{
    const saved = {saved};
    const apply = () => {{
      const root = document.documentElement;
      if (!root) return false;
      const systemDark = !!(window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);
      const resolved = saved === 'system' ? (systemDark ? 'dark' : 'light')
        : saved === 'custom' ? 'dark'
        : saved === 'pure_dark' ? 'dark'
        : saved;
      root.dataset.theme = resolved;
      root.dataset.themeVariant = saved === 'pure_dark' ? 'pure-dark' : '';
      root.style.colorScheme = resolved === 'light' ? 'light' : 'dark';
      // Read by the 3R-2 acceptance run to prove the seed ran before the bundle.
      window.__NEELIMA_THEME_SEED__ = resolved;
      // Timestamped so acceptance can prove the seed ran BEFORE the first
      // paint instead of inferring it from a post-load screenshot.
      window.__NEELIMA_THEME_SEED_AT__ = performance.now();
      return true;
    }};
    if (apply()) return;
    // Some WebView2 builds run document-created scripts before <html> exists.
    // MutationObserver callbacks are microtasks, so the seed still lands before
    // the first paint of the light `:root` palette.
    const observer = new MutationObserver(() => {{
      if (apply()) observer.disconnect();
    }});
    observer.observe(document, {{ childList: true, subtree: true }});
  }} catch (e) {{ /* never block startup for a theme */ }}
}})();"#
    )
}

pub fn register_hotkey(app: &tauri::AppHandle, hotkey: &str) -> Result<(), String> {
    let sc: Shortcut = hotkey
        .parse()
        .map_err(|e| format!("bad hotkey '{hotkey}': {e}"))?;
    let gs = app.global_shortcut();
    gs.unregister_all()
        .map_err(|e| format!("could not clear existing hotkey registrations: {e}"))?;
    gs.register(sc)
        .map_err(|e| format!("failed to register hotkey '{hotkey}': {e}"))?;
    Ok(())
}
