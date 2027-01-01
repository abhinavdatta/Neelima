// Neelima managed sign-in popup shim — injected as the initialization script
// of the provider-popup webview (webprov.rs), AFTER the mount nonce is
// embedded:
//   window.__LB_POPUP_NONCE__ = "<nonce>";
//
// This is NOT the adapter runtime. A popup page may never report ready /
// login_state / assistant pushes: the bridge rejects every non-popup message
// type from the popup label, so a captured popup page cannot forge provider
// pushes even with the nonce. The shim restores only the parts of the browser
// popup contract an OAuth handshake needs, so "Continue with Google" and
// "Sign in with Microsoft" can complete inside Neelima:
//   window.close()              -> closes the managed popup window
//   window.open(url)             -> another managed popup (same policy)
//   window.opener.postMessage   -> relayed into the provider page
//   window.opener.location = x  -> navigates the provider page (re-validated)
(function () {
  if (window.__LB_POPUP__) return;

  function post(obj) {
    try {
      if (!(window.__TAURI_INTERNALS__ && typeof window.__TAURI_INTERNALS__.invoke === "function")) return;
      window.__TAURI_INTERNALS__.invoke("lb_bridge", { msg: JSON.stringify(obj) }).catch(function () {});
    } catch (e) { /* transport is gone: the window is closing */ }
  }
  function nonce() { return window.__LB_POPUP_NONCE__ || ""; }

  var nativeClose = null;
  try { if (typeof window.close === "function") nativeClose = window.close.bind(window); } catch (e) { nativeClose = null; }
  window.close = function () {
    post({ t: "popup_close", nonce: nonce() });
    try { if (nativeClose) nativeClose(); } catch (e) { /* already closed */ }
  };

  window.open = function (url) {
    var target = url == null ? "" : String(url);
    if (target) post({ t: "open_popup", url: target, nonce: nonce() });
    return null;
  };

  var openerClosed = false;
  // The opener relay: an auth callback hands its result back through
  // window.opener (a postMessage or a location assignment). Both are relayed
  // to Rust, which delivers them on the real provider page with the popup's
  // own origin, so the page's origin checks still hold.
  var locationShim = {
    get href() { return "about:blank"; },
    set href(value) { navigateOpener(value); },
    assign: navigateOpener,
    replace: navigateOpener,
    toString: function () { return "about:blank"; },
  };
  var opener = {
    get closed() { return openerClosed; },
    close: function () { openerClosed = true; window.close(); },
    focus: function () {},
    blur: function () {},
    length: 0,
    postMessage: function (data) {
      post({ t: "popup_relay", kind: "message", data: data === undefined ? null : data, source_origin: location.origin || "", nonce: nonce() });
    },
  };
  function navigateOpener(value) {
    post({ t: "popup_relay", kind: "navigate", url: String(value), nonce: nonce() });
    return String(value);
  }
  // `opener.location` must be an accessor, NOT a data property: a callback
  // page writes `window.opener.location = "https://..."` (a plain string), and
  // only a setter on the opener object can intercept that assignment. Reads
  // (`window.opener.location.href = ...`, `.assign(...)`) go through the
  // shim object with its own href setter.
  Object.defineProperty(opener, "location", {
    configurable: false,
    get: function () { return locationShim; },
    set: function (value) { navigateOpener(value); },
  });
  try {
    Object.defineProperty(window, "opener", {
      configurable: false,
      get: function () { return opener; },
    });
  } catch (e) { /* the engine already provides an opener: leave it alone */ }

  window.__LB_POPUP__ = true;
})();
