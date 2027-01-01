// Neelima provider-page popup interception — injected into the provider
// webview on every page load (lib.rs on_page_load). "Continue with Google"
// and "Sign in with Microsoft" call window.open(); the engine would deny the
// new window, so the call becomes a managed-popup request instead. The
// ui_open_signin_popup command validates the caller (engine-truth webview
// label + live URL against the provider allowlist) and re-validates the
// target URL before anything opens.
(function () {
  if (window.__LB_POPUP_INTERCEPT__) return;
  window.open = function (url) {
    var target = url == null ? "" : String(url);
    if (target) {
      try {
        window.__TAURI_INTERNALS__.invoke("ui_open_signin_popup", { url: target }).catch(function () {});
      } catch (e) { /* transport unavailable: nothing is opened */ }
    }
    return null;
  };
  window.__LB_POPUP_INTERCEPT__ = true;
})();
