// Screen-reader announcements for arriving approval requests (Phase 3Q-4B).
//
// The approval card is visible and keyboard reachable, but nothing told a
// screen-reader user that it had appeared: the transcript is not a live region,
// and the card cannot be made one without re-announcing on every Approve/Reject
// press. So arrivals are announced through a dedicated hidden region with a
// short, purpose-built sentence.
//
// What goes in that sentence is a security decision as much as a copy decision:
// the announcement is read aloud and may be captured by assistive tooling, so it
// carries only the action and a bounded target — never the raw arguments. For a
// command it names the program, not the full command line, and environment
// assignments (`TOKEN=...`) are deliberately dropped.
import { summarizeToolCall } from "./approvalSummary";

/** The announcement-safe target length. Shorter than the card's 140. */
const ANNOUNCE_TARGET_MAX = 64;

export interface ApprovalAnnouncementInput {
  /** Stable identity for de-duplication (`call:<id>` / `bridge:<request id>`). */
  key: string;
  tool: string;
  args: unknown;
}

/**
 * Name the program a command starts, without its arguments or inline
 * environment. `GITHUB_TOKEN=abc npm test -- --watch` → `npm`.
 */
export function commandProgram(command: string | null | undefined): string | null {
  if (typeof command !== "string") return null;
  const line = command.split(/[\r\n]/).map((part) => part.trim()).find(Boolean);
  if (!line) return null;
  const tokens = line.split(/\s+/);
  const program = tokens.find((token) => !/^[A-Za-z_][A-Za-z0-9_]*=/.test(token));
  if (!program) return null;
  return program.length > ANNOUNCE_TARGET_MAX ? `${program.slice(0, ANNOUNCE_TARGET_MAX - 1)}…` : program;
}

function targetFor(tool: string, args: unknown): string | null {
  const record = args && typeof args === "object" && !Array.isArray(args) ? (args as Record<string, unknown>) : null;
  if (tool === "run_command") {
    const command = record && (typeof record.command === "string" ? record.command : typeof record.cmd === "string" ? record.cmd : null);
    return commandProgram(command);
  }
  return summarizeToolCall(tool, args, ANNOUNCE_TARGET_MAX).target;
}

/** One request, e.g. `Write hello.html`. */
export function describeApproval(tool: string, args: unknown): string {
  const { action } = summarizeToolCall(tool, args);
  const target = targetFor(tool, args);
  return target ? `${action} ${target}` : action;
}

/**
 * The sentence for one arrival batch. A batch is every request that became
 * pending together, so three parallel tool calls produce one announcement that
 * lists all three instead of three announcements racing each other.
 */
export function approvalAnnouncementText(items: ApprovalAnnouncementInput[]): string {
  if (items.length === 0) return "";
  const parts = items.map((item) => describeApproval(item.tool, item.args));
  if (items.length === 1) {
    return `Approval requested: ${parts[0]}. Focus the approval card to approve or reject.`;
  }
  return `${items.length} approvals requested: ${parts.join(" · ")}. Focus the approval card to approve or reject.`;
}
