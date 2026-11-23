// Pure parsing for the Phase 3O execution-check verdict.
//
// The backend (agent.rs `summarize_write_claims`) compares the model's DONE
// summary against the action ledger and appends one `system` transcript entry
// starting with "Execution check:". This module only classifies that text for
// presentation. It can never upgrade a claim: the status is derived from the
// exact wording Rust produced, and anything unrecognised stays a plain row.
//
// Shapes produced by the backend:
//   verified against recorded file operations — a, b
//   no successful write recorded for a, b (recorded as failed) — claim(s) unverified.
//   verified — a; unverified (no successful write recorded) — b.
//   the summary mentions 2 path(s) (a, b), but no file operations were recorded
//     for this task — these claims are unverified.

export type VerdictStatus = "verified" | "partial" | "unverified";
export type VerdictClaimState = "verified" | "unverified" | "failed";

export interface VerdictClaim {
  /** The workspace-relative path exactly as the backend reported it. */
  path: string;
  state: VerdictClaimState;
}

export interface Verdict {
  status: VerdictStatus;
  claims: VerdictClaim[];
  /** One truthful sentence describing what the check compared. */
  detail: string;
  /** The original message, kept so copy/tests always see the source text. */
  raw: string;
}

export const VERDICT_PREFIX = "Execution check: ";

const FAILED_SUFFIX = " (recorded as failed)";

function splitClaims(list: string, state: VerdictClaimState): VerdictClaim[] {
  return list
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean)
    .map((item) => {
      if (item.endsWith(FAILED_SUFFIX)) {
        return { path: item.slice(0, -FAILED_SUFFIX.length), state: "failed" as const };
      }
      return { path: item, state };
    });
}

function dedupe(claims: VerdictClaim[]): VerdictClaim[] {
  const seen = new Set<string>();
  return claims.filter((claim) => {
    const key = `${claim.state}:${claim.path}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

const plural = (n: number) => (n === 1 ? "" : "s");

/**
 * Classify one transcript entry. Returns `null` when the text is not an
 * execution check or does not match a shape this build understands — the
 * caller then renders it as an ordinary system row rather than guessing a
 * trust status.
 */
export function parseVerdict(text: string): Verdict | null {
  if (!text.startsWith(VERDICT_PREFIX)) return null;
  const body = text.slice(VERDICT_PREFIX.length).trim();
  const wrap = (status: VerdictStatus, claims: VerdictClaim[], detail: string): Verdict => ({
    status,
    claims: dedupe(claims),
    detail,
    raw: text,
  });

  let match = /^verified against recorded file operations — (.+)$/.exec(body);
  if (match) {
    const claims = splitClaims(match[1], "verified");
    if (!claims.length) return null;
    return wrap(
      "verified",
      claims,
      `${claims.length} claimed path${plural(claims.length)} matched a successful recorded file operation.`,
    );
  }

  match = /^verified — (.+); unverified \(no successful write recorded\) — (.+)\.$/.exec(body);
  if (match) {
    const verified = splitClaims(match[1], "verified");
    const unverified = splitClaims(match[2], "unverified");
    if (!verified.length && !unverified.length) return null;
    return wrap(
      "partial",
      [...verified, ...unverified],
      "Some claimed paths matched recorded writes; the rest have no successful write recorded.",
    );
  }

  match = /^no successful write recorded for (.+) — claim\(s\) unverified\.$/.exec(body);
  if (match) {
    const claims = splitClaims(match[1], "unverified");
    if (!claims.length) return null;
    return wrap(
      "unverified",
      claims,
      "No successful file operation was recorded for the claimed path(s).",
    );
  }

  match =
    /^the summary mentions (\d+) path\(s\) \((.+)\), but no file operations were recorded for this task — these claims are unverified\.$/.exec(
      body,
    );
  if (match) {
    const claims = splitClaims(match[2], "unverified");
    if (!claims.length) return null;
    return wrap(
      "unverified",
      claims,
      "No file operations were recorded for this task, so the summary's claims could not be checked.",
    );
  }

  return null;
}
