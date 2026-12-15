// Small, on-demand sign-in surface. Provider websites are never the workspace
// chat; normal prompts, responses, and tool approvals stay in Neelima.
import { useEffect, useRef, useState } from "preact/hooks";
import { setState, toast, useStore } from "../store";
import { cmd } from "../tauri";
import { providerSessionLabel, providerStateLabel } from "../providerStatus";
import { toastIconName, toastToneClass } from "../uiPrimitives";
import { Icon } from "./Icon";

export function ProviderPane() {
  const s = useStore();
  const host = useRef<HTMLDivElement>(null);
  const [diagnostic, setDiagnostic] = useState<any>(null);
  const [checking, setChecking] = useState(false);
  const webProfiles: any[] = s.providers?.web ?? [];
  const selectedProfileId = s.providerSelected.startsWith("web:") ? s.providerSelected.slice(4) : null;
  const selectedProfile = webProfiles.find((p) => p.id === selectedProfileId);

  const reportRect = () => {
    const el = host.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    if (r.width < 8 || r.height < 8) return;
    const dpr = window.devicePixelRatio || 1;
    cmd.webviewRect(
      Math.round(r.left * dpr),
      Math.round((r.top + window.scrollY) * dpr),
      Math.round(r.width * dpr),
      Math.round(r.height * dpr),
    ).catch(() => {});
  };

  useEffect(() => {
    reportRect();
    const ro = new ResizeObserver(reportRect);
    if (host.current) ro.observe(host.current);
    window.addEventListener("resize", reportRect);
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", reportRect);
      setState({ providerAuthOpen: false });
      cmd.webviewMode("chat").catch(() => {});
    };
  }, []);

  const openLogin = async () => {
    if (!selectedProfileId) {
      setState({ settingsOpen: true });
      return;
    }
    setState({ providerAuthOpen: true });
    try {
      reportRect();
      await new Promise((resolve) => setTimeout(resolve, 60));
      reportRect();
      await cmd.providersLogin(selectedProfileId);
    } catch (error) {
      setState({ providerAuthOpen: false });
      toast("error", String(error));
    }
  };

  const hideLogin = () => {
    setState({ providerAuthOpen: false });
    cmd.webviewMode("chat").catch((error) => toast("error", String(error)));
  };

  const testConnection = async () => {
    if (checking) return;
    setChecking(true);
    setDiagnostic(null);
    try {
      const result = await cmd.providerDiagnose();
      if (!result.mounted) {
        setDiagnostic({ status: "closed", connected: false, message: "The provider session is closed. Open the sign-in window first, then test again." });
        return;
      }
      setDiagnostic(result);
    } catch (error) {
      setDiagnostic({ status: "error", connected: false, message: `Connection test failed: ${String(error)}` });
    } finally {
      setChecking(false);
    }
  };

  const [probe, setProbe] = useState<any>(null);
  const [probing, setProbing] = useState(false);
  const runReadyCheck = async () => {
    if (!selectedProfileId || probing) return;
    setProbing(true);
    setProbe(null);
    try {
      const result = await cmd.providerProbe(`web:${selectedProfileId}`);
      setProbe(result);
      toast(
        result.ready ? "info" : "warn",
        result.ready
          ? "READY check passed — the assistant reply reached Neelima."
          : "The provider replied, but not with READY. The captured reply is shown below.",
      );
    } catch (error) {
      setProbe({ ok: false, error: String(error) });
      toast("error", `READY check failed: ${String(error)}`);
    } finally {
      setProbing(false);
    }
  };

  const matchedMarkers = (diagnostic?.matched_markers ?? []) as string[];
  const composerReady = diagnostic?.input_found === true;
  const connectionLooksUsable = diagnostic?.connected === true
    || (composerReady && (matchedMarkers.length > 0 || s.providerLoginState === "logged_in"));

  const status = providerSessionLabel(s.providerLoginState, s.providerMounted);
  const sessionTone = !s.providerMounted
    ? "neutral"
    : s.providerLoginState === "logged_in"
      ? "ok"
      : s.providerLoginState === "challenge" || s.providerLoginState === "logged_out"
        ? "warn"
        : "neutral";

  return (
    <section class="provider-pane" aria-label="Browser">
      <header class="provider-auth-header">
        <div class="provider-auth-title">
          <span class="provider-auth-icon"><Icon name={s.providerAuthOpen ? "spark" : "compass"} size={17} /></span>
          <span>{s.providerAuthOpen ? "Sign-in window" : "Browser"}</span>
        </div>
        <button class="provider-return" onClick={s.providerAuthOpen ? hideLogin : () => setState({ view: "chat", providerAuthOpen: false })}>
          {s.providerAuthOpen ? "Hide window" : <><Icon name="arrow-left" size={14} /> Back to chat</>}
        </button>
      </header>
      {/* The provider sign-in page is a native webview painted above this DOM, so
          a page-fixed toast stack would be hidden behind it. While that window
          is open, notifications move into this normal-flow strip instead: it
          takes height, the host below it shrinks, and the reported rect moves
          the webview down. Nothing is drawn over the webview. */}
      {s.providerAuthOpen && s.toasts.length > 0 ? (
        <div class="provider-notices" role="status" aria-live="polite">
          {s.toasts.map((t) => (
            <div class={toastToneClass(t.level)} key={t.id} title={t.text}>
              <span class="toast-icon" aria-hidden="true">
                <Icon name={toastIconName(t.level)} size={12} />
              </span>
              <span class="toast-text">{t.text}</span>
            </div>
          ))}
        </div>
      ) : null}
      <div class={s.providerAuthOpen ? "provider-host" : "provider-host provider-host-page"} ref={host}>
        {!s.providerAuthOpen ? (
          <div class="browser-page page-stack">
            <header class="page-head">
              <div>
                <div class="eyebrow">Provider session</div>
                <h2 class="page-title">Browser</h2>
                <p class="page-sub">Manage provider sign-in sessions and test connectivity. Not a general-purpose browser.</p>
              </div>
            </header>

            <div class="browser-grid">
              <section class="card browser-card">
                <div class="card-head">
                  <div>
                    <h3>Active provider session</h3>
                    <p class="micro">Sign-in stays inside the isolated provider window.</p>
                  </div>
                  <span class={`status-pill ${sessionTone}`}>{status}</span>
                </div>
                <div class="kv-list">
                  <div class="kv"><span>Provider</span><strong>{selectedProfile?.name ?? "No provider selected"}</strong></div>
                  <div class="kv"><span>Session state</span><strong>{s.providerMounted ? status : "No provider window open"}</strong></div>
                  {selectedProfile?.url ? <div class="kv"><span>Provider page</span><strong class="mono" title={selectedProfile.url}>{selectedProfile.url}</strong></div> : null}
                  {s.providerRequest ? <div class="kv"><span>Last request</span><strong>{providerStateLabel(s.providerRequest.state)}{s.providerEventNote ? ` · ${s.providerEventNote}` : ""}</strong></div> : null}
                </div>
                {s.providerLoginReason && s.providerLoginState !== "logged_in" ? <p class="browser-reason">{s.providerLoginReason}</p> : null}
                <div class="card-actions">
                  <button class="btn-ok" onClick={() => void openLogin()}>
                    {selectedProfile ? (s.providerMounted ? "Manage sign-in" : "Open sign-in window") : "Open Settings"}
                    {selectedProfile ? <Icon name="arrow-up-right" size={15} /> : <Icon name="settings" size={15} />}
                  </button>
                  {s.providerMounted ? (
                    <button class="btn-quiet" onClick={() => { void cmd.providersClose().catch((error) => toast("error", String(error))); }}>Close session</button>
                  ) : null}
                  <button class="btn-quiet" onClick={() => setState({ view: "chat", providerAuthOpen: false })}>Back to chat</button>
                </div>
              </section>

              <section class="card browser-card">
                <div class="card-head">
                  <div>
                    <h3>Connection checks</h3>
                    <p class="micro">Check provider reachability and configuration.</p>
                  </div>
                </div>
                <div class="card-actions check-actions">
                  <button class="btn-ok" disabled={checking} onClick={() => void testConnection()}>{checking ? "Checking provider…" : "Test connection"}</button>
                  <button class="btn-quiet" disabled={!selectedProfile || probing} onClick={() => void runReadyCheck()}>{probing ? "Running READY check…" : "Run READY check"}</button>
                </div>
                {diagnostic ? (
                  <div class={`provider-diagnostic ${diagnostic.connected || connectionLooksUsable ? "success" : "failure"}`} role="status" aria-live="polite">
                    <strong>{diagnostic.connected || connectionLooksUsable ? "Connection ready" : diagnostic.status === "loading" ? "Still loading" : "Connection not ready"}</strong>
                    <span>{diagnostic.message}</span>
                    {diagnostic.ping_ms != null ? <small>Bridge responded in {diagnostic.ping_ms} ms · sign-in: {diagnostic.login_state ?? "unknown"} · composer: {diagnostic.input_found ? "found" : "missing"}{diagnostic.visibility_state ? ` · page: ${diagnostic.visibility_state}` : ""}</small> : null}
                    {matchedMarkers.length ? <small>Signed-in evidence: {matchedMarkers.slice(0, 6).join(", ")}</small> : null}
                    <button class="link" onClick={() => void (async () => {
                      const requestLog = await cmd.requestLog().catch(() => [] as any[]);
                      navigator.clipboard.writeText(JSON.stringify({ ...diagnostic, provider_events: s.providerEvents, request_log: requestLog }, null, 2))
                        .then(() => toast("success", "Diagnostics copied to the clipboard."))
                        .catch(() => toast("error", "Could not copy diagnostics."));
                    })()}>Copy diagnostics</button>
                  </div>
                ) : (
                  <p class="micro no-result">No recent diagnostic result.</p>
                )}
                {probe ? (
                  <div class={`provider-diagnostic ${probe.ready ? "success" : "failure"}`} role="status" aria-live="polite">
                    <strong>{probe.ok ? (probe.ready ? "READY check passed" : "Reply captured (not READY)") : "READY check failed"}</strong>
                    {probe.error ? <span>{probe.error}</span> : <span>Captured after {probe.elapsed_ms} ms. This is the reply Neelima received through its normal pipeline.</span>}
                    {probe.reply ? <pre class="tool-out">{String(probe.reply).slice(0, 2000)}</pre> : null}
                    {probe.request_id ? <small>request {probe.request_id}</small> : null}
                  </div>
                ) : null}
              </section>
            </div>

            <section class="card browser-card browser-note">
              <p>The provider window handles sign-in and may also be used for task execution and skill authoring.</p>
              <p>Provider session data is stored locally on this device.</p>
              <p class="provider-disclaimer">Website adapters can change when providers update their sites. Signing in does not grant API access.</p>
            </section>
          </div>
        ) : null}
      </div>
    </section>
  );
}

export default ProviderPane;
