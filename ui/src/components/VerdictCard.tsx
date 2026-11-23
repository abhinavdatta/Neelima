// Execution-check verdict card (3Q-3b-2). Disk verification is the product's
// trust signal, so it gets its own card with a text status — never color alone.
// The status comes only from the backend's message; see ui/src/verdict.ts.
import { Icon } from "./Icon";
import type { Verdict, VerdictStatus } from "../verdict";

const LABELS: Record<VerdictStatus, string> = {
  verified: "Verified",
  partial: "Partial",
  unverified: "Unverified",
};

const ICONS: Record<VerdictStatus, "check" | "alert" | "close"> = {
  verified: "check",
  partial: "alert",
  unverified: "close",
};

export function VerdictCard({ verdict }: { verdict: Verdict }) {
  const verified = verdict.claims.filter((claim) => claim.state === "verified");
  const unverified = verdict.claims.filter((claim) => claim.state !== "verified");
  const label = LABELS[verdict.status];
  return (
    <div
      class={`verdict-card verdict-${verdict.status}`}
      role="status"
      aria-label={`Execution check: ${label}`}
    >
      <div class="verdict-head">
        <Icon name={ICONS[verdict.status]} size={15} />
        <span class="verdict-title">Execution check</span>
        <span class="verdict-badge">{label}</span>
      </div>
      <div class="verdict-detail">{verdict.detail}</div>
      {verified.length > 0 ? (
        <ul class="verdict-paths ok">
          {verified.map((claim) => (
            <li key={`ok:${claim.path}`}>
              <code>{claim.path}</code>
              <span class="verdict-tag">verified</span>
            </li>
          ))}
        </ul>
      ) : null}
      {unverified.length > 0 ? (
        <ul class="verdict-paths bad">
          {unverified.map((claim) => (
            <li key={`bad:${claim.path}`}>
              <code>{claim.path}</code>
              <span class="verdict-tag">{claim.state === "failed" ? "failed" : "unverified"}</span>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

export default VerdictCard;
