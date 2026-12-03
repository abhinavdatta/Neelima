//! run_command execution: guarded, streamed, capped, cancellable.
//! The denylist/allowlist check happens in the agent before calling in here.
//! Cancellation (Stop button / global hotkey) kills the child AND, on Windows,
//! its process tree via `taskkill /T /F`; on Unix the whole process group.
//!
//! E1: EVERY spawned process (cmd, git, taskkill, explorer, ...) is created
//! with CREATE_NO_WINDOW on Windows so nothing opens a console the user can
//! see — including git subprocesses kicked off from checkpoints.rs.

use std::process::Stdio;
use std::sync::Arc;
use std::time::Duration;

use tokio::io::AsyncReadExt;
use tokio::sync::Notify;

pub use crate::procspawn::hidden_std;
pub use crate::procspawn::hidden_tokio;

use crate::workspace::Workspace;

pub struct RunOutcome {
    pub ok: bool,
    pub output: String,
    pub exit_code: Option<i32>,
    pub timed_out: bool,
    pub killed: bool,
    /// Phase B2: the pre-cap buffer contained credential-shaped content that
    /// the cap would have cut in half. The caller must not queue `output` for
    /// the provider; it still keeps it locally as the transcript.
    pub policy_withheld: bool,
}

/// Run `command` with cwd confined to the workspace. `on_chunk` receives
/// streamed output as it arrives (agent emits it to the UI). Total retained
/// output is capped: we keep the TAIL (most recent) which is what matters for
/// debugging, with a truncation note.
pub async fn run_command_streaming(
    ws: &Workspace,
    cwd_rel: Option<&str>,
    command: &str,
    timeout_secs: u64,
    cap: usize,
    cancel: Arc<Notify>,
    mut on_chunk: impl FnMut(&str),
) -> RunOutcome {
    let cwd = match cwd_rel {
        Some(rel) => match ws.resolve(rel) {
            Ok(p) => p,
            Err(e) => {
                return RunOutcome {
                    ok: false,
                    output: format!("run_command: {e}"),
                    exit_code: None,
                    timed_out: false,
                    killed: false,
                    policy_withheld: false,
                }
            }
        },
        None => ws.root().to_path_buf(),
    };

    // Phase 4: refuse an empty command instead of handing the shell an empty
    // program line, and clamp the untrusted timeout before it reaches the
    // deadline arithmetic.
    if command.trim().is_empty() {
        return RunOutcome {
            ok: false,
            output: "run_command: missing command".into(),
            exit_code: None,
            timed_out: false,
            killed: false,
            policy_withheld: false,
        };
    }
    let timeout_secs = timeout_secs.clamp(1, MAX_COMMAND_TIMEOUT_SECS);

    #[cfg(windows)]
    let mut cmd = {
        let mut c = hidden_tokio("cmd");
        // cmd.exe has its own quote rules: it does NOT treat `\"` as an
        // escaped quote the way the MSVCRT argument convention does. Rust's
        // automatic arg quoting therefore wrapped the whole line in an extra
        // quote layer, and a command like `node -e "console.log('x')"` reached
        // node with a literal leading `"` (live Phase 3F failure: the arg came
        // through as an unterminated string). `raw_arg` writes `/C` and the
        // command text onto the command line EXACTLY as authored, so cmd.exe
        // sees the quotes the same way it would if the user typed the command
        // at its own prompt. Shell semantics, cwd confinement, the deny/
        // allowlist guard, approval mapping and cancellation are unchanged:
        // they all run on the same string long before this spawn.
        use std::os::windows::process::CommandExt;
        let s = c.as_std_mut();
        s.raw_arg("/C");
        s.raw_arg(command);
        c
    };
    #[cfg(not(windows))]
    let mut cmd = {
        let mut c = hidden_tokio("sh");
        c.args(["-c", command]);
        c
    };
    // E3: on Unix, run in our own process group so a kill can take the whole
    // tree down (the shell's children included), not just the shell itself.
    #[cfg(unix)]
    {
        use std::os::unix::process::CommandExt;
        unsafe {
            cmd.as_std_mut().pre_exec(|| {
                if libc::setsid() == -1 {
                    Err(std::io::Error::last_os_error())
                } else {
                    Ok(())
                }
            });
        }
    }

    cmd.current_dir(&cwd)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .kill_on_drop(true);

    let mut child = match cmd.spawn() {
        Ok(c) => c,
        Err(e) => {
            return RunOutcome {
                ok: false,
                output: format!("run_command: failed to spawn: {e}"),
                exit_code: None,
                timed_out: false,
                killed: false,
                policy_withheld: false,
            }
        }
    };

    let mut stdout = child.stdout.take().unwrap();
    let mut stderr = child.stderr.take().unwrap();
    let (chunk_tx, mut chunk_rx) = tokio::sync::mpsc::channel::<Vec<u8>>(64);
    let tx_out = chunk_tx.clone();
    let tx_err = chunk_tx;
    tokio::spawn(async move {
        let mut buf = [0u8; 8192];
        loop {
            match stdout.read(&mut buf).await {
                Ok(0) | Err(_) => break,
                Ok(n) => {
                    if tx_out.send(buf[..n].to_vec()).await.is_err() {
                        break;
                    }
                }
            }
        }
    });
    tokio::spawn(async move {
        let mut buf = [0u8; 8192];
        loop {
            match stderr.read(&mut buf).await {
                Ok(0) | Err(_) => break,
                Ok(n) => {
                    if tx_err.send(buf[..n].to_vec()).await.is_err() {
                        break;
                    }
                }
            }
        }
    });

    let mut retained = String::new();
    let mut truncated = false;
    let mut policy_withheld = false;

    let deadline = tokio::time::Instant::now() + Duration::from_secs(timeout_secs);
    let mut timed_out = false;
    let mut killed = false;
    let exit_code: Option<i32>;

    loop {
        tokio::select! {
            _ = cancel.notified() => {
                kill_tree(&child.id().unwrap_or(0)).await;
                killed = true;
                exit_code = child.wait().await.ok().and_then(|status| status.code());
                break;
            }
            _ = tokio::time::sleep_until(deadline) => {
                kill_tree(&child.id().unwrap_or(0)).await;
                timed_out = true;
                exit_code = child.wait().await.ok().and_then(|status| status.code());
                break;
            }
            item = chunk_rx.recv() => {
                match item {
                    Some(bytes) => {
                        let s = String::from_utf8_lossy(&bytes);
                        on_chunk(&s);
                        retained.push_str(&s);
                        if retained.len() > cap * 2
                            && trim_to_cap(&mut retained, cap, &mut policy_withheld)
                        {
                            truncated = true;
                        }
                    }
                    None => {
                        // both readers finished; wait for exit below
                        match child.wait().await {
                            Ok(st) => {
                                let code = st.code().unwrap_or(-1);
                                // Phase B2.1: this is the trim that runs on a
                                // normal exit, and for output between `cap` and
                                // `2 * cap` it is the ONLY one — so it must ask
                                // the policy too, on the buffer that still
                                // holds the whole value.
                                if trim_to_cap(&mut retained, cap, &mut policy_withheld) {
                                    truncated = true;
                                }
                                let mut out = String::new();
                                if truncated { out.push_str("[earlier output truncated; showing the tail]\n"); }
                                out.push_str(retained.trim_end());
                                if out.is_empty() {
                                    out = if code == 0 { "(no output, exit 0)".into() } else { format!("(no output, exit {code})") };
                                }
                                return RunOutcome { ok: code == 0, output: format!("{out}\n[exit code: {code}]"), exit_code: Some(code), timed_out: false, killed: false, policy_withheld };
                            }
                            Err(e) => return RunOutcome { ok: false, output: format!("run_command: wait failed: {e}"), exit_code: None, timed_out: false, killed: false, policy_withheld: false },
                        }
                    }
                }
            }
        }
    }

    // Drain any remaining buffered output after kill/timeout.
    while let Ok(bytes) = chunk_rx.try_recv() {
        retained.push_str(&String::from_utf8_lossy(&bytes));
    }
    // Same rule at the final cut: the decision is taken on the buffer that
    // still holds the whole value.
    if trim_to_cap(&mut retained, cap, &mut policy_withheld) {
        truncated = true;
    }
    let mut out = String::new();
    if truncated {
        out.push_str("[earlier output truncated; showing the tail]\n");
    }
    out.push_str(retained.trim_end());
    if timed_out {
        out.push_str(&format!(
            "\n[timed out after {timeout_secs}s — process killed]"
        ));
    }
    if killed {
        out.push_str("\n[cancelled by user — process tree killed]");
    }
    RunOutcome {
        ok: !killed && !timed_out,
        output: out,
        exit_code,
        timed_out,
        killed,
        policy_withheld,
    }
}

/// Phase B2: should this result be held back in full?
///
/// Called on the buffer *before* the output cap is applied. A credential that
/// straddles the cap is cut into a fragment that matches no shape, so scanning
/// after truncation can never see it. Holding the whole result is the fail
/// closed answer; the transcript still keeps the tail locally.
fn hold_for_policy(buffer: &str, cap: usize) -> bool {
    buffer.len() > cap && crate::outbound::would_change(buffer)
}

/// Cut `retained` down to its last `cap` bytes, taking the policy decision on
/// the buffer that still holds the whole value.
///
/// Every trim in this module goes through here. A cut applied without the
/// pre-trim scan leaves a fragment that matches no shape, and no later check —
/// not the agent's result cap, not the outbound scanner — can recover a value
/// whose prefix has already been thrown away. Returns whether it trimmed.
fn trim_to_cap(retained: &mut String, cap: usize, policy_withheld: &mut bool) -> bool {
    if retained.len() <= cap {
        return false;
    }
    if !*policy_withheld && hold_for_policy(retained, cap) {
        *policy_withheld = true;
    }
    let cut = retained.len() - cap;
    let boundary = (cut..retained.len())
        .find(|i| retained.is_char_boundary(*i))
        .unwrap_or(cut);
    retained.drain(..boundary);
    true
}

/// Kill the child process tree. On Windows `taskkill /T /F`; on Unix kill the
/// process group (+ pid) first, then the bare pid as a fallback.
async fn kill_tree(pid: &u32) {
    if *pid == 0 {
        return;
    }
    #[cfg(windows)]
    {
        let _ = hidden_tokio("taskkill")
            .args(["/PID", &pid.to_string(), "/T", "/F"])
            .output()
            .await;
    }
    #[cfg(unix)]
    {
        // Negative pid targets the whole process group (setsid made pgid==pid).
        let result = unsafe { libc::kill(-(*pid as libc::pid_t), libc::SIGKILL) };
        if result != 0 {
            let _ = unsafe { libc::kill(*pid as libc::pid_t, libc::SIGKILL) };
        }
    }
}

/// D6 helper: which pgid marker to use in tests.
#[cfg(unix)]
pub fn is_process_group_leader_note() -> &'static str {
    "children run in setsid'd groups; kill -9 -PID takes the whole tree"
}

/// Hard ceiling for a single `run_command`, in seconds. The timeout comes from
/// model output (`args.timeout`), so it is untrusted input: a value near
/// `u64::MAX` used to overflow `Instant + Duration` and panic the agent task.
pub const MAX_COMMAND_TIMEOUT_SECS: u64 = 3600;

/// Windows regression tests for the quote-contract fix (Phase 3F live defect:
/// `cmd /C` received the command wrapped in MSVCRT-style quotes, which cmd.exe
/// mis-parses; `raw_arg` hands it the line unmodified).
#[cfg(all(test, windows))]
mod windows_quote_tests {
    use super::*;

    fn tmp_ws() -> (std::path::PathBuf, Workspace) {
        let dir = std::env::temp_dir().join(format!(
            "neelima-exec-wqt-{}",
            uuid::Uuid::new_v4().simple().to_string()
        ));
        std::fs::create_dir_all(&dir).unwrap();
        let ws = Workspace::open(&dir).unwrap();
        (dir, ws)
    }

    async fn run(ws: &Workspace, command: &str, timeout: u64) -> RunOutcome {
        let cancel = Arc::new(Notify::new());
        run_command_streaming(ws, None, command, timeout, 4096, cancel, |_| {}).await
    }

    /// Embedded double quotes and quoted semicolons must reach the program
    /// intact: under the old quoting the `-e` script arrived as an unterminated
    /// string (SyntaxError, exit 1).
    #[tokio::test]
    async fn quoted_script_with_semicolons_reaches_the_program_intact() {
        let (dir, ws) = tmp_ws();
        let out = run(
            &ws,
            "node -e \"console.log('QT-ONE'); console.log('QT-TWO'); process.exit(0)\"",
            20,
        )
        .await;
        assert!(out.ok, "quoting fix regressed: {}", out.output);
        assert!(out.output.contains("QT-ONE"), "{}", out.output);
        assert!(out.output.contains("QT-TWO"), "{}", out.output);
        assert!(out.output.contains("[exit code: 0]"), "{}", out.output);
        assert_eq!(out.exit_code, Some(0), "the numeric code is retained");
        std::fs::remove_dir_all(&dir).unwrap();
    }

    /// Spaces and Unicode inside quoted arguments survive the line as-is.
    #[tokio::test]
    async fn quoted_unicode_and_spaces_survive_the_command_line() {
        let (dir, ws) = tmp_ws();
        let out = run(
            &ws,
            "node -e \"console.log('ünïcode 塩 two words'); process.exit(0)\"",
            20,
        )
        .await;
        assert!(out.ok, "{}", out.output);
        assert!(
            out.output.contains("ünïcode 塩 two words"),
            "{}",
            out.output
        );
        std::fs::remove_dir_all(&dir).unwrap();
    }

    /// An intentional nonzero exit must still be reported truthfully.
    #[tokio::test]
    async fn an_intentional_nonzero_exit_is_reported_truthfully() {
        let (dir, ws) = tmp_ws();
        let out = run(&ws, "node -e \"console.log('BYE'); process.exit(7)\"", 20).await;
        assert!(!out.ok, "{}", out.output);
        assert!(out.output.contains("BYE"), "{}", out.output);
        assert!(out.output.contains("[exit code: 7]"), "{}", out.output);
        assert_eq!(out.exit_code, Some(7), "a nonzero code is retained as data");
        std::fs::remove_dir_all(&dir).unwrap();
    }

    /// A malformed program fails through cmd's own error path with a recorded
    /// exit status (truthful), not as a success or a parse garbage.
    #[tokio::test]
    async fn a_malformed_program_is_refused_with_a_recorded_status() {
        let (dir, ws) = tmp_ws();
        let out = run(&ws, "definitely-not-a-real-program-xyz9x7 --flag one", 20).await;
        assert!(!out.ok, "{}", out.output);
        assert!(out.output.contains("[exit code: 1]"), "{}", out.output);
        assert_eq!(
            out.exit_code,
            Some(1),
            "the shell's failure code is retained"
        );
        std::fs::remove_dir_all(&dir).unwrap();
    }

    /// Cancellation of a bounded long-running command still kills the tree and
    /// reports the kill, not a success.
    #[tokio::test]
    async fn cancelling_a_long_command_kills_the_tree_and_reports_truthfully() {
        let (dir, ws) = tmp_ws();
        let cancel = Arc::new(Notify::new());
        let cancel2 = cancel.clone();
        let run = tokio::spawn(async move {
            run_command_streaming(&ws, None, "ping -n 12 127.0.0.1", 30, 4096, cancel2, |_| {})
                .await
        });
        tokio::time::sleep(Duration::from_millis(400)).await;
        cancel.notify_one();
        let out = run.await.unwrap();
        assert!(out.killed, "{}", out.output);
        assert!(!out.ok, "{}", out.output);
        assert!(out.output.contains("process tree killed"), "{}", out.output);
        std::fs::remove_dir_all(&dir).unwrap();
    }

    /// Basic execution contract (Phase 3G acceptance 1): the simplest
    /// quote-free invocation still works and reports a real version line.
    #[tokio::test]
    async fn the_simplest_invocation_node_version_still_works() {
        let (dir, ws) = tmp_ws();
        let out = run(&ws, "node --version", 20).await;
        assert!(out.ok, "{}", out.output);
        let first = out.output.lines().next().unwrap_or("");
        assert!(
            first.starts_with('v') && first[1..].chars().all(|c| c.is_ascii_digit() || c == '.'),
            "unexpected node version line: {first}"
        );
        assert!(out.output.contains("[exit code: 0]"), "{}", out.output);
        std::fs::remove_dir_all(&dir).unwrap();
    }

    /// Phase 3G acceptance 7+9: the child receives EXACT argument values —
    /// metacharacters (`&&`, `&`, `") arrive as ORDINARY DATA inside the
    /// same argument, no extra argument is invented, and nothing is executed
    /// twice. The fixture script prints the child's own argv verbatim, so
    /// this validates what the child got, not merely that the exit was 0.
    #[tokio::test]
    async fn the_child_receives_argument_values_verbatim_with_metacharacters_as_data() {
        let (dir, ws) = tmp_ws();
        // Prints each argv element from index 2 as `<index>:<value>`.
        std::fs::write(
            dir.join("argecho.js"),
            "process.argv.slice(2).forEach((a,i)=>console.log(i+':'+a));",
        )
        .unwrap();
        let out = run(
            &ws,
            "node argecho.js \"two words\" 'sq-arg' \"amp && grave\" \"win\\path\" --x=plain",
            20,
        )
        .await;
        assert!(out.ok, "{}", out.output);
        // Exact values the child saw, in order:
        assert!(out.output.contains("0:two words"), "{}", out.output);
        assert!(out.output.contains("1:'sq-arg'"), "{}", out.output); // cmd keeps single quotes literal
        assert!(out.output.contains("2:amp && grave"), "{}", out.output); // metachars stayed DATA
        assert!(out.output.contains("3:win\\path"), "{}", out.output); // backslash preserved
        assert!(out.output.contains("4:--x=plain"), "{}", out.output);
        // Proof there was no accidental second command: exactly 5 argv lines
        // arrived — nothing `&&`-chopped the line into extra echoes — and
        // every marked value above is one of them.
        let indexed = out
            .output
            .lines()
            .filter(|l| l.chars().next().map_or(false, |c| c.is_ascii_digit()))
            .count();
        assert_eq!(
            indexed, 5,
            "the `&&` must stay argument data: {}",
            out.output
        );
        std::fs::remove_dir_all(&dir).unwrap();
    }
}

/// Clamp an untrusted command timeout into a safe window.
/// Returns the value to use and `None` when the input was adjusted.
pub fn clamp_timeout(requested: Option<u64>) -> u64 {
    requested
        .unwrap_or(DEFAULT_COMMAND_TIMEOUT_SECS)
        .clamp(1, MAX_COMMAND_TIMEOUT_SECS)
}

/// Default used when the model supplies no timeout (matches Settings default).
pub const DEFAULT_COMMAND_TIMEOUT_SECS: u64 = 120;

#[cfg(test)]
mod phase4_tests {
    use super::*;
    use std::sync::Arc;

    /// Phase B2: the cap must not be able to hide a credential by cutting it in
    /// half. The pre-cap buffer carries the whole token, so the decision is
    /// taken there; the fragment that survives the cut matches nothing.
    #[test]
    fn a_token_straddling_the_output_cap_is_held() {
        let cap = 64usize;
        let token = "sk-abcdefghijklmnopqrstuvwxyz0123456789";
        let buffer = format!("{token}{}", "B".repeat(30));
        assert!(buffer.len() > cap);
        assert!(hold_for_policy(&buffer, cap), "the whole value was visible");

        // What the cap would have left behind: the tail, starting inside the
        // token, with the `sk-` prefix already gone.
        let tail = &buffer[buffer.len() - cap..];
        assert!(!tail.contains("sk-"), "the surviving fragment has no prefix");
        assert!(!crate::outbound::would_change(tail), "and matches no shape");

        assert!(!hold_for_policy("tests passed in 3.2s\nno secrets here", cap));
        assert!(
            !hold_for_policy(&"y".repeat(cap), cap),
            "a buffer at the cap was not truncated, so the ordinary scan applies"
        );
    }

    /// Phase B2.1 regression: the guarantee must also hold where the process
    /// exits NORMALLY. Output between `cap` and `2 * cap` never trips the
    /// incremental trim, so the completion cut is the only cut applied — and it
    /// used to run without consulting the policy at all.
    ///
    /// Geometry: cap 256, output 306 bytes, so the cut lands 10 bytes into the
    /// token. The surviving tail therefore has no `sk-` prefix and matches no
    /// shape, which is exactly why the decision has to be taken before the cut.
    /// This runs a real child through `run_command_streaming`; it does not call
    /// the helper directly.
    #[tokio::test]
    async fn a_normal_exit_does_not_let_the_completion_cut_split_a_token() {
        const CAP: usize = 256;
        let token = "sk-abcdefghijklmnopqrstuvwxyz0123456789";
        let (dir, ws) = tmp_ws();
        // 40 + 39 + 227 = 306 bytes: over the cap, under twice the cap.
        std::fs::write(
            dir.join("emit.js"),
            format!(
                "process.stdout.write('{}' + '{}' + '{}');",
                "L".repeat(40),
                token,
                "T".repeat(227)
            ),
        )
        .unwrap();

        let cancel = Arc::new(Notify::new());
        let out = run_command_streaming(&ws, None, "node emit.js", 30, CAP, cancel, |_| {}).await;

        assert!(
            out.ok && !out.timed_out && !out.killed,
            "the child must exit normally for this test to mean anything: {}",
            out.output
        );
        assert_eq!(out.exit_code, Some(0), "{}", out.output);

        // Prove the geometry rather than assuming it: the tail carries the
        // fragment with the prefix already gone.
        assert!(
            !out.output.contains("sk-"),
            "geometry wrong — the surviving tail still carries the prefix: {}",
            out.output
        );
        assert!(
            out.output.contains("hijklmnopqrstuvwxyz"),
            "geometry wrong — the cut did not land inside the token: {}",
            out.output
        );
        assert!(
            !crate::outbound::would_change(&out.output),
            "the fragment must match no shape for this test to prove anything: {}",
            out.output
        );

        // …so the pre-cut decision is the only thing standing between the
        // fragment and the provider. `agent.rs` queues `withheld_notice()`
        // instead of the output whenever this flag is set.
        assert!(
            out.policy_withheld,
            "the normal-completion trim cut without asking the policy: {}",
            out.output
        );
        assert!(
            !crate::outbound::withheld_notice().contains("hijklmnopqrstuvwxyz"),
            "the notice itself must not carry the fragment"
        );
        let _ = std::fs::remove_dir_all(&dir);
    }

    fn tmp_ws() -> (std::path::PathBuf, Workspace) {
        let dir = std::env::temp_dir().join(format!(
            "neelima-exec-p4-{}",
            uuid::Uuid::new_v4().simple().to_string()
        ));
        std::fs::create_dir_all(&dir).unwrap();
        let ws = Workspace::open(&dir).unwrap();
        (dir, ws)
    }

    async fn run(ws: &Workspace, cwd: Option<&str>, command: &str, timeout: u64) -> RunOutcome {
        let cancel = Arc::new(Notify::new());
        run_command_streaming(ws, cwd, command, timeout, 4096, cancel, |_| {}).await
    }

    /// The timeout is model-supplied. Before Phase 4 an unbounded value reached
    /// `Instant + Duration` and panicked the agent task (verified separately:
    /// `Instant::now() + Duration::from_secs(u64::MAX)` overflows).
    #[tokio::test]
    async fn an_absurd_model_timeout_cannot_panic_the_runner() {
        let (dir, ws) = tmp_ws();
        let out = run(&ws, None, "echo bounded", u64::MAX).await;
        assert!(out.ok, "{}", out.output);
        assert!(out.output.contains("bounded"), "{}", out.output);
        assert!(!out.timed_out && !out.killed);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn timeout_is_clamped_to_the_documented_ceiling() {
        assert_eq!(clamp_timeout(None), DEFAULT_COMMAND_TIMEOUT_SECS);
        assert_eq!(clamp_timeout(Some(0)), 1);
        assert_eq!(clamp_timeout(Some(30)), 30);
        assert_eq!(clamp_timeout(Some(u64::MAX)), MAX_COMMAND_TIMEOUT_SECS);
        assert_eq!(clamp_timeout(Some(90_000)), MAX_COMMAND_TIMEOUT_SECS);
    }

    #[tokio::test]
    async fn an_empty_command_is_refused_instead_of_handing_the_shell_nothing() {
        let (dir, ws) = tmp_ws();
        for command in ["", "   ", "\t\n"] {
            let out = run(&ws, None, command, 5).await;
            assert!(!out.ok, "empty command must not report success");
            assert!(
                out.output.contains("missing command"),
                "expected a clear refusal, got {:?}",
                out.output
            );
        }
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[tokio::test]
    async fn a_workspace_escaping_cwd_is_refused_before_execution() {
        let (dir, ws) = tmp_ws();
        for cwd in ["../..", "/", "C:\\Windows", ".."] {
            let out = run(&ws, Some(cwd), "echo should-not-run", 5).await;
            assert!(!out.ok, "cwd {cwd:?} must be refused");
            assert!(
                out.output.starts_with("run_command:"),
                "got {:?}",
                out.output
            );
            assert!(!out.output.contains("should-not-run"));
        }
        let _ = std::fs::remove_dir_all(&dir);
    }
}

#[cfg(all(test, unix))]
mod tests {
    use super::*;

    #[tokio::test]
    async fn cancellation_kills_background_processes_too() {
        let root = std::env::temp_dir().join(format!(
            "neelima-exec-kill-{}",
            uuid::Uuid::new_v4().simple()
        ));
        std::fs::create_dir_all(&root).unwrap();
        let ws = Workspace::open(&root).unwrap();
        let marker = root.join("child-finished.txt");
        let escaped_marker = marker.to_string_lossy().replace('\'', "'\\''");
        let command = format!("(sleep 1; printf done > '{escaped_marker}') & wait");
        let cancel = Arc::new(Notify::new());
        let cancel_task = cancel.clone();
        let run = tokio::spawn(async move {
            run_command_streaming(&ws, None, &command, 10, 1024, cancel_task, |_| {}).await
        });

        tokio::time::sleep(Duration::from_millis(100)).await;
        cancel.notify_one();
        let outcome = run.await.unwrap();
        assert!(outcome.killed);
        assert!(outcome.output.contains("process tree killed"));

        tokio::time::sleep(Duration::from_millis(1200)).await;
        assert!(!marker.exists(), "background child survived cancellation");
        std::fs::remove_dir_all(&root).unwrap();
    }
}
