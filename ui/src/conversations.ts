/** Conversation grouping — the single source of the "one chat = one row" model.
 *
 *  Rust stores one task record per conversation since the in-place
 *  continuation change (a message sent in an existing chat reuses the record
 *  instead of minting a new one). Older builds stored one record per message,
 *  grouped under a stable `conversation_id`. Every history surface (sidebar
 *  recent list, Tasks pane, search results) renders CONVERSATIONS, so legacy
 *  multi-record groups collapse into the single row they always represented,
 *  and new 1:1 data passes through unchanged.
 */
import { cmd } from "./tauri";
import type { TaskMeta, TranscriptEntry } from "./types";

export interface ConversationRow {
  /** Stable conversation id (the first record's id in legacy groups). */
  id: string;
  /** The record to continue from: the newest of the group. */
  task: TaskMeta;
  /** The record whose title names the conversation: the oldest of the group. */
  head: TaskMeta;
  /** All records of the conversation, oldest first. */
  tasks: TaskMeta[];
  title: string;
  workspace: string;
  provider: string;
  status: string;
  /** Last activity — what history lists sort and display by. */
  activity_ms: number;
}

/** Last activity of a record: the in-place continuation stamp, else the run
 *  end, else the creation time. Matches the backend list_tasks sort key. */
export function activityOf(task: TaskMeta): number {
  return (task.updated_ms ?? task.ended_ms ?? task.started_ms) || task.started_ms || 0;
}

/** The conversation a record belongs to. Legacy rows may carry an empty
 *  conversation_id — they are conversations of their own. */
export function conversationKey(task: TaskMeta): string {
  return task.conversation_id || task.id;
}

export function groupConversations(tasks: TaskMeta[]): ConversationRow[] {
  const groups = new Map<string, TaskMeta[]>();
  for (const task of tasks) {
    const key = conversationKey(task);
    const list = groups.get(key);
    if (list) list.push(task);
    else groups.set(key, [task]);
  }
  const rows: ConversationRow[] = [];
  for (const [id, list] of groups) {
    const sorted = [...list].sort((a, b) => (a.started_ms || 0) - (b.started_ms || 0));
    const head = sorted[0];
    const task = sorted[sorted.length - 1];
    rows.push({
      id,
      task,
      head,
      tasks: sorted,
      title: head.title || task.title || "Untitled conversation",
      workspace: head.workspace || task.workspace || "",
      provider: task.provider || head.provider || "",
      status: task.status || head.status || "unknown",
      activity_ms: Math.max(...sorted.map(activityOf)),
    });
  }
  rows.sort((a, b) => b.activity_ms - a.activity_ms);
  return rows;
}

/** Open a conversation as one history: merges the transcripts of all its
 *  records chronologically and returns the record the next send continues
 *  from (the newest). This is THE open path for chat history — the sidebar,
 *  the Tasks pane and search all route through it so one conversation always
 *  loads as one chat, never as a per-message fragment. */
export async function openConversation(
  conversationId: string,
): Promise<{ entries: TranscriptEntry[]; task: TaskMeta }> {
  const convo = await cmd.historyConversation(conversationId);
  const tasks = Array.isArray(convo?.tasks) ? convo.tasks : [];
  const entries = Array.isArray(convo?.entries) ? convo.entries : [];
  const task = tasks.length
    ? tasks[tasks.length - 1]
    : ({
        id: conversationId,
        title: "Conversation",
        started_ms: 0,
        ended_ms: null,
        workspace: "",
        provider: "",
        status: "unknown",
        iterations: 0,
        conversation_id: conversationId,
      } as TaskMeta);
  return { entries, task };
}
