//! Deletion guard for tasks/conversations while an agent is running
//! (BUG-0008 / BUG-0014).
//!
//! Policy: deleting a task or conversation that a running agent still owns is
//! refused with an explicit message. The ActiveAgent slot is held for the whole
//! check-and-delete, so a task start or continuation cannot publish a running
//! task between the guard check and the directory removal. Lock order is
//! `ActiveAgent` -> `HistoryStore::transcript_lock`, matching task start
//! (`CheckpointGate` -> `ActiveAgent`) without taking the gate here.
//!
//! `HistoryStore` itself never recreates a deleted task: transcript appends and
//! metadata updates require the task's existing `meta.json`, and deleted task
//! ids are tombstoned for the process lifetime.

use std::sync::Arc;

use crate::agent::{ActiveAgent, AgentShared};
use crate::datacontrols::{self, ConversationDeleteResult};
use crate::history::{valid_task_id, HistoryStore};

/// Refusal shown for a single task delete while its conversation is running.
pub const RUNNING_TASK_DELETE_MESSAGE: &str =
    "this conversation is still running — stop the active task before deleting it";

/// Refusal shown for a bulk conversation delete that includes the running task.
pub const RUNNING_BULK_DELETE_MESSAGE: &str =
    "a selected conversation is still running — stop the active task before deleting conversations";

/// Refusal shown for DELETE ALL while any task is running.
pub const RUNNING_WIPE_MESSAGE: &str =
    "a task is still running — stop the active task before deleting all conversations";

/// Deliberate confirmation phrase error, preserved from the original command.
pub const WIPE_CONFIRM_ERROR: &str = "type DELETE ALL exactly to wipe every conversation";

/// Result of the guarded DELETE ALL path.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct WipeOutcome {
    pub removed: Vec<String>,
    pub errors: Vec<String>,
}

/// Identity of the active task, read while the caller holds the ActiveAgent slot.
fn running_identity(slot: &Option<Arc<AgentShared>>) -> Option<(String, String)> {
    let shared = slot.as_ref()?;
    let task_id = shared
        .task_id
        .lock()
        .unwrap_or_else(|poison| poison.into_inner())
        .clone()?;
    let conversation_id = shared
        .conversation_id
        .lock()
        .unwrap_or_else(|poison| poison.into_inner())
        .clone()
        .filter(|id| !id.is_empty())
        .unwrap_or_else(|| task_id.clone());
    Some((task_id, conversation_id))
}

/// Conversation key of a stored task; falls back to the task id for legacy or
/// missing metadata (matching `datacontrols::plan_conversation_delete`).
fn conversation_key(history: &HistoryStore, task_id: &str) -> String {
    history
        .read_task_meta(task_id)
        .map(|meta| {
            if meta.conversation_id.is_empty() {
                meta.id
            } else {
                meta.conversation_id
            }
        })
        .unwrap_or_else(|_| task_id.to_string())
}

/// Delete one task unless it, or another task in its conversation, is running.
pub fn delete_task(
    active: &ActiveAgent,
    history: &HistoryStore,
    task_id: &str,
) -> Result<(), String> {
    if !valid_task_id(task_id) {
        return Err("invalid task ID".into());
    }
    let slot = active
        .0
        .lock()
        .unwrap_or_else(|poison| poison.into_inner());
    if let Some((running_task, running_conversation)) = running_identity(&slot) {
        if running_task == task_id || running_conversation == conversation_key(history, task_id) {
            return Err(RUNNING_TASK_DELETE_MESSAGE.into());
        }
    }
    history.delete_task(task_id)
}

/// Delete every task in the selected conversations. Refuses the whole request
/// (no partial deletion) when the running task belongs to any selection.
pub fn delete_conversations(
    active: &ActiveAgent,
    history: &HistoryStore,
    conversation_ids: &[String],
) -> Result<ConversationDeleteResult, String> {
    if conversation_ids.is_empty() {
        return Err("no conversations were selected".into());
    }
    let slot = active
        .0
        .lock()
        .unwrap_or_else(|poison| poison.into_inner());
    if let Some((running_task, running_conversation)) = running_identity(&slot) {
        if conversation_ids
            .iter()
            .any(|id| id == &running_task || id == &running_conversation)
        {
            return Err(RUNNING_BULK_DELETE_MESSAGE.into());
        }
    }
    let metas = history.list_tasks(100_000);
    let mut result = datacontrols::plan_conversation_delete(&metas, conversation_ids)?;
    for id in &result.removed_tasks {
        if let Err(error) = history.delete_task(id) {
            result.errors.push(format!("task {id}: {error}"));
        }
    }
    // Only the tasks that were actually removed remain in the list.
    result
        .removed_tasks
        .retain(|id| !result.errors.iter().any(|e| e.starts_with(&format!("task {id}:"))));
    Ok(result)
}

/// DELETE ALL. Refuses while any task is running so its transcript/finalization
/// cannot recreate an orphaned task directory.
pub fn wipe_conversations(
    active: &ActiveAgent,
    history: &HistoryStore,
    confirm: &str,
) -> Result<WipeOutcome, String> {
    if confirm != datacontrols::WIPE_CONFIRM_PHRASE {
        return Err(WIPE_CONFIRM_ERROR.into());
    }
    let slot = active
        .0
        .lock()
        .unwrap_or_else(|poison| poison.into_inner());
    if running_identity(&slot).is_some() {
        return Err(RUNNING_WIPE_MESSAGE.into());
    }
    let metas = history.list_tasks(100_000);
    let plan = datacontrols::plan_wipe(&metas);
    let mut outcome = WipeOutcome::default();
    for id in &plan {
        match history.delete_task(id) {
            Ok(()) => outcome.removed.push(id.clone()),
            Err(error) => outcome.errors.push(format!("task {id}: {error}")),
        }
    }
    Ok(outcome)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::agent::AgentState;
    use crate::history::TranscriptEntry;
    use std::path::PathBuf;
    use std::sync::atomic::{AtomicU64, Ordering};
    use std::sync::{mpsc, Arc, Barrier, Mutex};

    static NEXT_ID: AtomicU64 = AtomicU64::new(1);

    fn root(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "neelima-deletion-{name}-{}-{}",
            std::process::id(),
            NEXT_ID.fetch_add(1, Ordering::SeqCst)
        ));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn new_id() -> String {
        let n = NEXT_ID.fetch_add(1, Ordering::SeqCst);
        format!("{:08x}{:024x}", std::process::id(), n)
    }

    fn entry(id: u64, kind: &str, text: &str) -> TranscriptEntry {
        TranscriptEntry {
            id,
            ts: 0,
            kind: kind.into(),
            text: text.into(),
            calls: Vec::new(),
            diff: None,
            injection_warning: None,
        }
    }

    fn shared_agent(task_id: &str, conversation_id: Option<&str>) -> Arc<AgentShared> {
        let (cmd_tx, cmd_rx) = tokio::sync::mpsc::unbounded_channel();
        Arc::new(AgentShared {
            cmd_tx,
            cmd_rx: Mutex::new(Some(cmd_rx)),
            state: Mutex::new(AgentState::Executing),
            task_id: Mutex::new(Some(task_id.to_string())),
            conversation_id: Mutex::new(conversation_id.map(str::to_string)),
        })
    }

    fn activate(active: &ActiveAgent, task_id: &str, conversation_id: &str) {
        *active.0.lock().unwrap() = Some(shared_agent(task_id, Some(conversation_id)));
    }

    fn cleanup(root: &PathBuf) {
        let _ = std::fs::remove_dir_all(root);
    }

    #[test]
    fn idle_task_delete_removes_the_task_directory() {
        let dir = root("idle-delete");
        let history = HistoryStore::new(dir.clone());
        let a = new_id();
        let b = new_id();
        history.create_task(&a, "first", "ws", "manual").unwrap();
        history.create_task(&b, "second", "ws", "manual").unwrap();
        history.append(&a, &entry(1, "assistant", "hello")).unwrap();

        let active = ActiveAgent::default();
        delete_task(&active, &history, &a).unwrap();

        assert!(!history.task_dir(&a).exists(), "deleted task directory is gone");
        assert_eq!(history.read_transcript(&a, 10).unwrap().len(), 0);
        assert!(history.contains_task(&b), "unrelated task stays intact");
        cleanup(&dir);
    }

    #[test]
    fn running_task_delete_is_refused_and_keeps_transcript_writable() {
        let dir = root("running-single");
        let history = HistoryStore::new(dir.clone());
        let a = new_id();
        let sibling = new_id();
        let other = new_id();
        history.create_task(&a, "running", "ws", "manual").unwrap();
        history
            .create_task_in_conversation(&sibling, &a, "sibling", "ws", "manual")
            .unwrap();
        history.create_task(&other, "other", "ws", "manual").unwrap();

        let active = ActiveAgent::default();
        activate(&active, &a, &a);

        assert_eq!(
            delete_task(&active, &history, &a).unwrap_err(),
            RUNNING_TASK_DELETE_MESSAGE
        );
        assert!(history.contains_task(&a));
        history
            .append(&a, &entry(2, "assistant", "still running"))
            .unwrap();
        assert_eq!(history.read_transcript(&a, 10).unwrap().len(), 1);

        // A sibling task in the running conversation is refused too.
        assert_eq!(
            delete_task(&active, &history, &sibling).unwrap_err(),
            RUNNING_TASK_DELETE_MESSAGE
        );
        assert!(history.contains_task(&sibling));

        // Another conversation can still be deleted while a task runs elsewhere.
        delete_task(&active, &history, &other).unwrap();
        assert!(!history.contains_task(&other));
        assert!(history.contains_task(&a));
        assert!(history.contains_task(&sibling));
        cleanup(&dir);
    }

    #[test]
    fn bulk_delete_refuses_a_selected_running_conversation_atomically() {
        let dir = root("bulk-delete");
        let history = HistoryStore::new(dir.clone());
        let running_task = new_id();
        let idle_task = new_id();
        let idle_task_2 = new_id();
        history
            .create_task(&running_task, "running", "ws", "manual")
            .unwrap();
        history
            .create_task(&idle_task, "idle", "ws", "manual")
            .unwrap();

        let active = ActiveAgent::default();
        activate(&active, &running_task, &running_task);

        // An unrelated conversation can be deleted while the task runs.
        let outcome = delete_conversations(
            &active,
            &history,
            std::slice::from_ref(&idle_task),
        )
        .unwrap();
        assert_eq!(outcome.removed_tasks, vec![idle_task.clone()]);
        assert!(!history.contains_task(&idle_task));
        assert!(history.contains_task(&running_task));

        // A mixed bulk request that includes the running conversation is refused
        // before any task is removed.
        history
            .create_task(&idle_task_2, "idle 2", "ws", "manual")
            .unwrap();
        let err = delete_conversations(
            &active,
            &history,
            &[running_task.clone(), idle_task_2.clone()],
        )
        .unwrap_err();
        assert_eq!(err, RUNNING_BULK_DELETE_MESSAGE);
        assert!(history.contains_task(&running_task));
        assert!(history.contains_task(&idle_task_2));

        // Selecting only the running conversation is refused too.
        let err = delete_conversations(&active, &history, &[running_task.clone()]).unwrap_err();
        assert_eq!(err, RUNNING_BULK_DELETE_MESSAGE);
        assert!(history.contains_task(&running_task));
        cleanup(&dir);
    }

    #[test]
    fn wipe_refuses_while_a_task_runs_and_works_after_stop() {
        let dir = root("wipe");
        let history = HistoryStore::new(dir.clone());
        let a = new_id();
        let b = new_id();
        history.create_task(&a, "a", "ws", "manual").unwrap();
        history.create_task(&b, "b", "ws", "manual").unwrap();
        let active = ActiveAgent::default();
        activate(&active, &a, &a);

        assert_eq!(
            wipe_conversations(&active, &history, datacontrols::WIPE_CONFIRM_PHRASE).unwrap_err(),
            RUNNING_WIPE_MESSAGE
        );
        assert!(history.contains_task(&a));
        assert!(history.contains_task(&b));

        assert_eq!(
            wipe_conversations(&active, &history, "delete all").unwrap_err(),
            WIPE_CONFIRM_ERROR
        );

        active.clear(&a);
        let outcome =
            wipe_conversations(&active, &history, datacontrols::WIPE_CONFIRM_PHRASE).unwrap();
        assert_eq!(outcome.errors, Vec::<String>::new());
        assert_eq!(outcome.removed.len(), 2);
        assert!(!history.task_dir(&a).exists());
        assert!(!history.task_dir(&b).exists());
        assert!(history.list_tasks(10).is_empty());
        cleanup(&dir);
    }

    #[test]
    fn agent_completion_during_delete_request_leaves_no_zombie() {
        let dir = root("complete-race");
        let history = Arc::new(HistoryStore::new(dir.clone()));
        let task = new_id();
        let mut meta = history.create_task(&task, "task", "ws", "manual").unwrap();
        let active = Arc::new(ActiveAgent::default());
        activate(&active, &task, &task);

        let (ready_tx, ready_rx) = mpsc::channel();
        let (finish_tx, finish_rx) = mpsc::channel::<()>();
        let worker_history = Arc::clone(&history);
        let worker_active = Arc::clone(&active);
        let worker_task = task.clone();
        let mut worker_meta = meta.clone();
        let worker = std::thread::spawn(move || {
            ready_tx.send(()).unwrap();
            finish_rx.recv().unwrap();
            worker_meta.status = "done".into();
            worker_meta.ended_ms = Some(crate::history::now_ms());
            worker_history.append_once(&worker_task, &entry(1, "done", "Completed")).unwrap();
            worker_history.update_task(&worker_meta).unwrap();
            worker_active.clear(&worker_task);
        });
        ready_rx.recv().unwrap();

        // The agent is still running: the delete request is refused.
        assert_eq!(
            delete_task(&active, &history, &task).unwrap_err(),
            RUNNING_TASK_DELETE_MESSAGE
        );
        assert!(history.contains_task(&task));

        // The agent completes, then the delete succeeds with no directory left.
        finish_tx.send(()).unwrap();
        worker.join().unwrap();
        delete_task(&active, &history, &task).unwrap();
        assert!(!history.task_dir(&task).exists());
        assert!(!history.contains_task(&task));

        // Late finalization after the delete cannot recreate anything.
        assert!(!history.fail_if_running(&task).unwrap());
        assert!(history
            .append(&task, &entry(2, "assistant", "late"))
            .is_err());
        assert!(history.update_task(&meta).is_err());
        assert!(!history.task_dir(&task).exists());

        // Restart recovery sees nothing.
        drop(history);
        let reopened = HistoryStore::new(dir.clone());
        let (recovered, warnings) = reopened.recover_running_tasks().unwrap();
        assert_eq!(recovered, 0);
        assert!(warnings.is_empty());
        assert!(reopened.list_tasks(10).is_empty());
        assert!(!reopened.task_dir(&task).exists());
        cleanup(&dir);
    }

    #[test]
    fn agent_failure_during_delete_request_leaves_no_zombie() {
        let dir = root("failure-race");
        let history = Arc::new(HistoryStore::new(dir.clone()));
        let task = new_id();
        history.create_task(&task, "task", "ws", "manual").unwrap();
        let active = Arc::new(ActiveAgent::default());
        activate(&active, &task, &task);

        let (ready_tx, ready_rx) = mpsc::channel();
        let (finish_tx, finish_rx) = mpsc::channel::<()>();
        let worker_history = Arc::clone(&history);
        let worker_active = Arc::clone(&active);
        let worker_task = task.clone();
        let worker = std::thread::spawn(move || {
            ready_tx.send(()).unwrap();
            finish_rx.recv().unwrap();
            worker_history
                .append_once(&worker_task, &entry(1, "error", "provider failed"))
                .unwrap();
            worker_history.fail_if_running(&worker_task).unwrap();
            worker_active.clear(&worker_task);
        });
        ready_rx.recv().unwrap();

        assert_eq!(
            delete_task(&active, &history, &task).unwrap_err(),
            RUNNING_TASK_DELETE_MESSAGE
        );

        finish_tx.send(()).unwrap();
        worker.join().unwrap();
        delete_task(&active, &history, &task).unwrap();
        assert!(!history.task_dir(&task).exists());
        // A deleted id cannot be reused to resurrect the record in this process.
        assert!(history.create_task(&task, "again", "ws", "manual").is_err());

        drop(history);
        let reopened = HistoryStore::new(dir.clone());
        let (recovered, _) = reopened.recover_running_tasks().unwrap();
        assert_eq!(recovered, 0);
        assert!(reopened.list_tasks(10).is_empty());
        assert!(!reopened.task_dir(&task).exists());
        cleanup(&dir);
    }

    #[test]
    fn transcript_append_racing_deletion_never_recreates_the_directory() {
        let dir = root("append-race");
        let history = Arc::new(HistoryStore::new(dir.clone()));
        let active = Arc::new(ActiveAgent::default());

        for i in 0..24u64 {
            let task = new_id();
            history.create_task(&task, "racing", "ws", "manual").unwrap();
            let barrier = Arc::new(Barrier::new(2));
            let writer_history = Arc::clone(&history);
            let deleter_history = Arc::clone(&history);
            let deleter_active = Arc::clone(&active);
            let writer_task = task.clone();
            let deleter_task = task.clone();
            let writer_barrier = Arc::clone(&barrier);
            let deleter_barrier = Arc::clone(&barrier);
            let (writer_err_tx, writer_err_rx) = mpsc::channel::<Result<(), String>>();
            std::thread::scope(|scope| {
                scope.spawn(move || {
                    writer_barrier.wait();
                    let result = writer_history
                        .append_once(&writer_task, &entry(i + 1, "assistant", "racing write"))
                        .map(|_| ());
                    writer_err_tx.send(result).unwrap();
                });
                scope.spawn(move || {
                    deleter_barrier.wait();
                    delete_task(&deleter_active, &deleter_history, &deleter_task).unwrap();
                });
            });
            let write_result = writer_err_rx.recv().unwrap();
            if let Err(error) = &write_result {
                assert!(
                    error == "task not found" || error == "task was deleted",
                    "unexpected append error: {error}"
                );
            }
            assert!(
                !history.task_dir(&task).exists(),
                "iteration {i}: an append after delete must not recreate the task directory"
            );
            assert!(
                !history.list_tasks(100_000).iter().any(|m| m.id == task),
                "iteration {i}: deleted task must not remain listable"
            );
        }
        cleanup(&dir);
    }

    #[test]
    fn restart_after_deletion_keeps_other_conversations_and_no_zombie() {
        let dir = root("restart");
        let history = HistoryStore::new(dir.clone());
        let deleted = new_id();
        let kept = new_id();
        history
            .create_task(&deleted, "deleted", "ws", "manual")
            .unwrap();
        let mut kept_meta = history.create_task(&kept, "kept", "ws", "manual").unwrap();
        kept_meta.status = "done".into();
        kept_meta.ended_ms = Some(crate::history::now_ms());
        history.update_task(&kept_meta).unwrap();
        history
            .append(&kept, &entry(1, "assistant", "kept entry"))
            .unwrap();

        let active = ActiveAgent::default();
        delete_task(&active, &history, &deleted).unwrap();
        drop(history);

        let reopened = HistoryStore::new(dir.clone());
        let (recovered, warnings) = reopened.recover_running_tasks().unwrap();
        assert_eq!(recovered, 0);
        assert!(warnings.is_empty());
        assert!(!reopened.task_dir(&deleted).exists());
        assert_eq!(reopened.list_tasks(10).len(), 1);
        assert_eq!(reopened.list_tasks(10)[0].id, kept);
        assert_eq!(reopened.read_transcript(&kept, 10).unwrap().len(), 1);
        cleanup(&dir);
    }
}
