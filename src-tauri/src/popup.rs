//! A6: the managed sign-in popup. "Continue with Google" and "Sign in with
//! Microsoft" call `window.open()` on the provider page. The engine-level
//! new-window handler stays deny-all (webprov.rs), and the provider page's
//! `window.open` is intercepted instead (`popup_intercept.js`, injected on
//! every provider page load by lib.rs) and turned into the dedicated
//! `ui_open_signin_popup` command. This module then opens ONE managed popup
//! window:
//!   - label `POPUP_LABEL`, so the bridge routes its messages to the popup
//!     protocol and nothing else;
//!   - the popup shim as its initialization script, AFTER the per-popup nonce
//!     is embedded (the popup never learns the provider mount's nonce);
//!   - the provider mount's origin policy and browser data directory, so the
//!     auth cookies the sign-in page sets are the provider page's own;
//!   - a navigation guard with the same allowlist as the provider mount.
//!
//! The popup speaks ONLY `popup_close` / `open_popup` / `popup_relay`; the
//! bridge validates its origin and nonce on every message, and relay origins
//! are computed from the popup's REAL URL — never from page-claimed values.

use serde_json::{json, Value};
use tauri::webview::NewWindowResponse;
use tauri::{Emitter, Manager};

use crate::bridge::BridgeHub;
use crate::webprov::{provider_url_allowed, PROVIDER_LABEL, WebviewState};

/// A6: the managed sign-in popup. ONE popup at a time with a fixed label, so
/// the bridge can route its messages to the popup protocol and nothing else.
pub const POPUP_LABEL: &str = "provider-popup";

/// A6: the popup's initialization script — the per-popup nonce FIRST, then the
/// shim that restores the browser popup contract (window.close, window.open and
/// the window.opener relay). The popup never learns the provider mount's nonce.
fn popup_injection_script(nonce: &str) -> String {
    format!(
        "window.__LB_POPUP_NONCE__ = {};\n{}",
        serde_json::to_string(nonce).unwrap_or_else(|_| "\"\"".into()),
        include_str!("popup_shim.js")
    )
}

/// The provider profile's browser data directory (webprov keeps its own copy
/// private; the layout is app_data_dir/provider-profiles/<profile>, confined
/// by the same checks). The popup MUST share it, or the auth cookies the
/// sign-in page sets would land in a throwaway session the provider page never
/// sees and the sign-in would silently not stick.
#[cfg(any(target_os = "windows", target_os = "linux"))]
fn popup_data_dir(app: &tauri::AppHandle, profile_id: &str) -> Result<std::path::PathBuf, String> {
    let profiles = app
        .path()
        .app_data_dir()
        .map_err(|e| e.to_string())?
        .join("provider-profiles");
    let base = crate::webprov::profile_dir_path(&profiles, profile_id)?;
    std::fs::create_dir_all(&base).map_err(|e| e.to_string())?;
    crate::webprov::confine_profile_dir(&profiles, &base)?;
    Ok(base)
}

/// 16-byte stable store id for macOS WKWebsiteDataStore — the same hash as
/// webprov's private `store_id`, so the popup joins the provider's store.
#[cfg(target_os = "macos")]
fn store_id(profile_id: &str) -> [u8; 16] {
    let mut out = [0u8; 16];
    let mut h1: u64 = 0xcbf29ce484222325;
    let mut h2: u64 = 0x9e3779b97f4a7c15;
    for b in profile_id.as_bytes() {
        h1 ^= *b as u64;
        h1 = h1.wrapping_mul(0x100000001b3);
        h2 = h2.wrapping_add((*b as u64).wrapping_mul(31)).rotate_left(7);
    }
    out[..8].copy_from_slice(&h1.to_le_bytes());
    out[8..].copy_from_slice(&h2.to_le_bytes());
    out
}

/// The profile whose provider page is mounted right now, if any.
fn mounted_profile_id(app: &tauri::AppHandle) -> Option<String> {
    app.try_state::<std::sync::Arc<WebviewState>>()
        .and_then(|state| state.mounted.lock().ok().and_then(|mounted| mounted.clone()))
        .map(|mounted| mounted.profile_id)
}

/// A6: open the managed sign-in popup for `target` — an OAuth sign-in page the
/// provider page opened with window.open, or a recursive open from the popup
/// itself. The target is re-validated against the live provider policy; a
/// disallowed target is refused and never opened. A popup that is already open
/// is closed first, so every popup starts with a fresh window and a fresh
/// nonce.
pub fn popup_open_requested(app: &tauri::AppHandle, target: &str) {
    let Some(hub) = app.try_state::<std::sync::Arc<BridgeHub>>() else {
        return;
    };
    let Some((adapter_url, primary_host, auth_domains)) = hub.provider_policy() else {
        let _ = app.emit(
            "evt",
            json!({
                "kind": "notify",
                "level": "warn",
                "text": "A sign-in popup was requested while no provider page is open. Nothing was opened."
            }),
        );
        return;
    };
    let Ok(url) = tauri::Url::parse(target) else {
        let _ = app.emit(
            "evt",
            json!({
                "kind": "notify",
                "level": "warn",
                "text": "Blocked a sign-in popup with an invalid address. Nothing was opened outside Neelima."
            }),
        );
        return;
    };
    if !provider_url_allowed(&url, &adapter_url, &primary_host, &auth_domains, false) {
        let host = url.host_str().unwrap_or(url.scheme()).to_string();
        hub.note(format!(
            "popup deny host={host} adapter={primary_host} reason=not_allowlisted"
        ));
        let _ = app.emit(
            "evt",
            json!({
                "kind": "notify",
                "level": "warn",
                "text": format!(
                    "Blocked a sign-in popup to {host}. Only this provider's own sign-in pages may open inside Neelima."
                )
            }),
        );
        return;
    }
    hub.note(format!(
        "popup allow host={} adapter={primary_host} reason=managed_sign_in",
        url.host_str().unwrap_or("")
    ));
    // A recursive open or a second sign-in click replaces the live popup so
    // every popup gets a fresh window and a fresh nonce.
    if let Some(existing) = app.get_webview_window(POPUP_LABEL) {
        let _ = existing.close();
    }
    let nonce = hub.new_popup_nonce();
    hub.set_popup_origin(&adapter_url, &primary_host, &auth_domains);
    let script = popup_injection_script(&nonce);
    let nav_url = adapter_url.clone();
    let nav_primary = primary_host.clone();
    let nav_auth = auth_domains.clone();
    let nav_app = app.clone();
    let builder = tauri::WebviewWindowBuilder::new(
        app,
        POPUP_LABEL,
        tauri::WebviewUrl::External(url),
    )
    .title("Neelima sign-in")
    .inner_size(560.0, 760.0)
    .min_inner_size(420.0, 560.0)
    .center()
    .initialization_script(script)
    .on_navigation(move |url| {
        if provider_url_allowed(url, &nav_url, &nav_primary, &nav_auth, false) {
            return true;
        }
        let host = url.host_str().unwrap_or(url.scheme()).to_string();
        let _ = nav_app.emit(
            "evt",
            json!({
                "kind": "notify",
                "level": "warn",
                "text": format!(
                    "Blocked navigation in the sign-in popup to {host}. Only the provider's sign-in pages may load there."
                )
            }),
        );
        false
    })
    // The shim handles window.open inside the popup page; anything that still
    // reaches the engine is refused so no native window ever opens.
    .on_new_window(|_url, _features| NewWindowResponse::Deny);
    // The popup shares the provider profile's browser data (see
    // popup_data_dir). Without a mounted profile there is nothing to share,
    // and the popup must not silently get a throwaway session.
    let Some(profile_id) = mounted_profile_id(app) else {
        hub.note("popup refused: no mounted provider profile".into());
        hub.clear_popup();
        return;
    };
    #[cfg(any(target_os = "windows", target_os = "linux"))]
    let builder = match popup_data_dir(app, &profile_id) {
        Ok(dir) => builder.data_directory(dir),
        Err(error) => {
            hub.note(format!("popup data directory unavailable: {error}"));
            hub.clear_popup();
            return;
        }
    };
    #[cfg(target_os = "macos")]
    let builder = builder.data_store_identifier(store_id(&profile_id));
    let built = builder.build();
    match built {
        Ok(window) => {
            // Closing the window with the titlebar button must revoke the popup
            // protocol exactly like a shim-driven close.
            let close_app = app.clone();
            window.on_window_event(move |event| {
                if let tauri::WindowEvent::Destroyed = event {
                    if let Some(hub) = close_app.try_state::<std::sync::Arc<BridgeHub>>() {
                        hub.clear_popup();
                    }
                }
            });
        }
        Err(error) => {
            hub.note(format!("popup window failed: {error}"));
            hub.clear_popup();
        }
    }
}

/// A6: the provider page's `window.open` becomes this command (the
/// interception script is injected on every provider page load by lib.rs).
/// Caller identity is ENGINE truth, never page-claimed: the command accepts
/// only the provider webview, and only while its live URL is on the provider
/// allowlist — a foreign page that navigated the provider webview away, or
/// any other webview, is refused. The target is then re-validated against the
/// provider policy by `popup_open_requested` before anything opens.
#[tauri::command]
pub fn ui_open_signin_popup(webview: tauri::Webview, url: String) -> Result<(), String> {
    if webview.label() != PROVIDER_LABEL {
        return Err("ui_open_signin_popup: only the provider page may request a sign-in popup".into());
    }
    let app = webview.app_handle().clone();
    let Some(hub) = app.try_state::<std::sync::Arc<BridgeHub>>() else {
        return Err("ui_open_signin_popup: bridge unavailable".into());
    };
    let caller = webview
        .url()
        .map_err(|e| format!("ui_open_signin_popup: could not read caller URL: {e}"))?;
    if !hub.origin_allowed(&caller, false) {
        return Err("ui_open_signin_popup: caller origin is not allowlisted".into());
    }
    popup_open_requested(&app, &url);
    Ok(())
}

/// A6: close the managed sign-in popup and revoke the popup protocol (the
/// shim's window.close, the provider unmounting, or a sign-in flow that gave
/// up). Idempotent: closing an absent popup is not an error.
pub fn popup_close_requested(app: &tauri::AppHandle) {
    if let Some(window) = app.get_webview_window(POPUP_LABEL) {
        let _ = window.close();
    }
    if let Some(hub) = app.try_state::<std::sync::Arc<BridgeHub>>() {
        hub.clear_popup();
    }
}

/// A6: relay a postMessage the sign-in popup sent to its opener into the live
/// provider page. The MessageEvent's origin is computed from the popup
/// webview's REAL current URL — never from the page-claimed source_origin —
/// so the provider page's own origin checks still hold.
pub fn popup_relay_message(webview: &tauri::Webview, data: Value) {
    let app = webview.app_handle().clone();
    let origin = webview
        .url()
        .map(|url| {
            let port = url.port().map(|p| format!(":{p}")).unwrap_or_default();
            format!("{}://{}{}", url.scheme(), url.host_str().unwrap_or(""), port)
        })
        .unwrap_or_default();
    let Some(target) = app.get_webview(PROVIDER_LABEL) else {
        return;
    };
    let payload = serde_json::to_string(&data).unwrap_or_else(|_| "null".into());
    let origin_json = serde_json::to_string(&origin).unwrap_or_else(|_| "\"\"".into());
    let js = format!(
        "(function(){{try{{window.dispatchEvent(new MessageEvent('message',{{data:{payload},origin:{origin_json}}}));}}catch(e){{}}}})();"
    );
    let _ = target.eval(js);
}

/// A6: the popup assigned window.opener.location — navigate the live provider
/// page to `target` instead, re-validated against the provider policy so a
/// captured popup cannot steer the provider window off its allowlist.
pub fn popup_relay_navigate(app: &tauri::AppHandle, target: &str) {
    let Some(hub) = app.try_state::<std::sync::Arc<BridgeHub>>() else {
        return;
    };
    let Some((adapter_url, primary_host, auth_domains)) = hub.provider_policy() else {
        return;
    };
    let Ok(url) = tauri::Url::parse(target) else {
        return;
    };
    if !provider_url_allowed(&url, &adapter_url, &primary_host, &auth_domains, false) {
        let host = url.host_str().unwrap_or(url.scheme()).to_string();
        hub.note(format!(
            "popup opener navigate deny host={host} adapter={primary_host} reason=not_allowlisted"
        ));
        let _ = app.emit(
            "evt",
            json!({
                "kind": "notify",
                "level": "warn",
                "text": format!(
                    "Blocked a redirect of the provider page to {host}. Only the provider's own pages may load in the provider window."
                )
            }),
        );
        return;
    }
    let Some(webview) = app.get_webview(PROVIDER_LABEL) else {
        return;
    };
    // An in-page navigation, so the provider's own navigation guard sees and
    // re-checks it like every other navigation.
    let js = format!(
        "window.location.assign({});",
        serde_json::to_string(target).unwrap_or_else(|_| "\"\"".into())
    );
    if let Err(error) = webview.eval(js) {
        hub.note(format!("popup opener navigate failed: {error}"));
    }
}
