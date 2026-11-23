// Approval cards describe what a tool will do before showing the raw JSON.
// This is a presentation-only summary: the backend's approval binding still
// uses the untouched arguments, and nothing here can change a decision.

export interface ApprovalSummary {
  /** Short verb phrase, e.g. "Write" or "Run command". */
  action: string;
  /** The path/command/pattern the action targets, or null when absent. */
  target: string | null;
}

const ACTIONS: Record<string, string> = {
  read_file: "Read",
  write_file: "Write",
  edit_file: "Edit",
  delete_file: "Delete",
  list_dir: "List folder",
  glob: "Find files",
  grep: "Search files",
  run_command: "Run command",
};

const TARGET_KEYS = [
  "path",
  "file",
  "file_path",
  "dir",
  "directory",
  "pattern",
  "query",
  "command",
  "cmd",
  "url",
];

const COMMAND_FIRST_KEYS = ["command", "cmd", ...TARGET_KEYS];

function firstString(record: Record<string, unknown>, keys: string[]): string | null {
  for (const key of keys) {
    const value = record[key];
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return null;
}

/**
 * Summarise one pending tool call for the approval card.
 *
 * @param tool  Tool name exactly as reported by the backend.
 * @param args  The call's arguments (untrusted; only read, never executed).
 * @param maxLen Maximum target length before a visible ellipsis is appended.
 */
export function summarizeToolCall(tool: string, args: unknown, maxLen = 140): ApprovalSummary {
  const record =
    args && typeof args === "object" && !Array.isArray(args)
      ? (args as Record<string, unknown>)
      : {};
  const action = ACTIONS[tool] ?? (tool || "Tool");
  const keys = tool === "run_command" ? COMMAND_FIRST_KEYS : TARGET_KEYS;
  let target = firstString(record, keys);
  if (!target) {
    // Unknown tool with an unrecognised argument name: name its subject anyway.
    for (const value of Object.values(record)) {
      if (typeof value === "string" && value.trim()) {
        target = value.trim();
        break;
      }
    }
  }
  if (target && target.length > maxLen) {
    target = `${target.slice(0, Math.max(0, maxLen - 1))}…`;
  }
  return { action, target };
}
