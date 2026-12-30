// AIQ-4: Browser AI consent & safeguards section for Settings → Safety.
//
// Six independent, separately revocable permissions (never one broad
// consent), subscription detection OFF by default with an informed-consent
// note, per-provider policy acknowledgement display, and the standing
// safeguards text (emergency stop lives on the titlebar hotkey already;
// this section links the concepts). Pure presentation over the normalized
// BrowserAiSettings value; persistence flows through the Settings save().
import { Icon } from "../Icon";
import {
  BROWSER_AI_PERMISSIONS,
  BROWSER_AI_POLICY_VERSION,
  normalizeBrowserAi,
  type BrowserAiSettings,
} from "../../aiq/browserAi";

interface Props {
  value: BrowserAiSettings | undefined;
  /** Persist the next value (Settings save()). */
  onChange: (next: BrowserAiSettings) => void;
  /** AIQ-4C: the configured web providers, so acknowledgement can be
   *  requested and stored PER PROVIDER (never one broad consent). */
  webProviders?: Array<{ id: string; name: string }>;
}

export function BrowserAiSection({ value, onChange, webProviders = [] }: Props) {
  const state = normalizeBrowserAi(value);
  const ackCount = Object.keys(state.policy_ack).length;
  const toggle = (id: (typeof BROWSER_AI_PERMISSIONS)[number]["id"], next: boolean) => {
    onChange({ ...state, [id]: next });
  };
  // AIQ-4C: store an acknowledgement per provider at the CURRENT policy
  // version. A later version bump re-requests acknowledgement (the Rust gate
  // compares versions before every send).
  const acknowledge = (providerId: string) => {
    onChange({
      ...state,
      policy_ack: {
        ...state.policy_ack,
        [providerId.replace(/^web:/, "")]: { version: BROWSER_AI_POLICY_VERSION, at: Date.now() },
      },
    });
  };
  return (
    <div class="opt-card opt-card-wide">
      <div class="opt-card-head">
        <span class="opt-icon" aria-hidden="true"><Icon name="compass" size={15} /></span>
        <div class="opt-card-copy">
          <h4>Browser AI permissions</h4>
          <p>
            Browser AI works through the Neelima extension in your logged-in provider session.
            Each permission below is stored and revocable separately — they are never combined
            into one broad consent. Passwords, cookies, session tokens and authentication headers
            are never extracted; human-verification walls always pause automation and are never
            bypassed. The backend re-checks every one of these before each send — revocation is
            immediate, not applied on the next restart.
          </p>
        </div>
      </div>
      {state.emergency_stop ? (
        <div class="aiq-perm-note danger" role="alert">
          <Icon name="alert" size={13} />
          <span>
            Emergency stop is ACTIVE: every browser-AI action is refused until you turn the switch
            below off. Provider account restrictions or bans remain possible whenever an
            integration violates a provider's own policies — the stop does not undo anything the
            provider already received.
          </span>
        </div>
      ) : null}
      <div class="aiq-perm">
        <div class="aiq-perm-copy">
          <div class="aiq-perm-label">
            <span class="aiq-perm-index">0</span>
            Emergency stop
            <span class="aiq-status broken mini">halts all</span>
          </div>
          <div class="aiq-perm-desc">
            Refuses every browser-AI action (prompts, images, context) regardless of the switches
            below. Use it to halt the integration instantly; per-provider disables remain
            available through the individual permissions.
          </div>
        </div>
        <button
          type="button"
          role="switch"
          class={`editor-switch${state.emergency_stop ? " on" : ""}`}
          aria-checked={state.emergency_stop}
          aria-label="Browser AI emergency stop"
          onClick={() => onChange({ ...state, emergency_stop: !state.emergency_stop })}
        ><span aria-hidden="true" /></button>
      </div>
      <div class="aiq-perms">
        {BROWSER_AI_PERMISSIONS.map((permission) => (
          <div class="aiq-perm" key={permission.id}>
            <div class="aiq-perm-copy">
              <div class="aiq-perm-label">
                <span class="aiq-perm-index">{permission.index}</span>
                {permission.label}
                {permission.restricted ? <span class="aiq-status broken mini">restricted</span> : null}
                {permission.offByDefault ? <span class="aiq-status missing mini">off by default</span> : null}
              </div>
              <div class="aiq-perm-desc">{permission.description}</div>
              {permission.id === "detect_subscription" && state.detect_subscription ? (
                <div class="aiq-perm-note">
                  <Icon name="alert" size={13} />
                  <span>
                    A detected subscription or plan label is information only: it is not API access,
                    extra quota, or permission to bypass provider limits. It will be shown with the
                    time it was observed and may be stale.
                  </span>
                </div>
              ) : null}
              {permission.id === "automate_ui" && state.automate_ui ? (
                <div class="aiq-perm-note danger">
                  <Icon name="alert" size={13} />
                  <span>
                    Automation is bounded by the provider's own terms. If an integration path cannot
                    be established as compliant, Neelima keeps it disabled even with this permission on.
                  </span>
                </div>
              ) : null}
            </div>
            <button
              type="button"
              role="switch"
              class={`editor-switch${state[permission.id] ? " on" : ""}`}
              aria-checked={state[permission.id]}
              aria-label={permission.label}
              onClick={() => toggle(permission.id, !state[permission.id])}
            ><span aria-hidden="true" /></button>
          </div>
        ))}
      </div>
      <div class="aiq-ack-row">
        <Icon name="shield" size={14} />
        <span>
          {ackCount > 0
            ? `${ackCount} provider policy acknowledgement${ackCount === 1 ? "" : "s"} stored locally with the acknowledged policy version. A materially relevant provider policy change re-requests acknowledgement before the next browser prompt.`
            : "No provider policy acknowledgements stored yet. Browser sends stay blocked until the provider's integration policy is acknowledged below."}
        </span>
      </div>
      {webProviders.length ? (
        <div class="aiq-ack-list">
          {webProviders.map((provider) => {
            const ack = state.policy_ack[provider.id.replace(/^web:/, "")];
            const current = ack?.version === BROWSER_AI_POLICY_VERSION;
            return (
              <div class="aiq-ack-provider" key={provider.id}>
                <span class="aiq-perm-label">
                  {provider.name}
                  {current ? (
                    <span class="aiq-status ok mini">acknowledged {BROWSER_AI_POLICY_VERSION}</span>
                  ) : ack ? (
                    <span class="aiq-status missing mini">stale: {ack.version}</span>
                  ) : (
                    <span class="aiq-status missing mini">not acknowledged</span>
                  )}
                </span>
                {current ? null : (
                  <button
                    type="button"
                    class="btn btn-sm"
                    onClick={() => acknowledge(provider.id)}
                  >
                    Acknowledge policy {BROWSER_AI_POLICY_VERSION}
                  </button>
                )}
              </div>
            );
          })}
          <p class="opt-hint">
            Acknowledging stores the policy version locally; it is NOT permission to perform
            automation a provider prohibits. If an integration path cannot be established as
            compliant, it stays disabled even with every permission on.
          </p>
        </div>
      ) : (
        <p class="opt-hint">No web providers configured yet — acknowledgements appear here once one is added.</p>
      )}
      <p class="opt-hint">
        Emergency stop: the switch above halts every browser-AI action immediately, and the
        status bar shows a persistent "Browser AI active" indicator whenever a web provider is
        the selected target with the integration connected. Neelima never claims
        "no network traffic" — browser AI means your prompts go to the provider you chose, which
        also collects data independently under its own policies.
      </p>
    </div>
  );
}

export default BrowserAiSection;
