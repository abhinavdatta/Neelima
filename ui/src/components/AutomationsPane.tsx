// Automations pane: live agent activity, running-command output, emergency stop.
import { toast, useStore } from "../store";
import { cmd } from "../tauri";
import { isAgentRunning } from "../agentState";
import { ExecutionHistory } from "./ExecutionHistory";

export function AutomationsPane() {
  const s = useStore();
  const running = isAgentRunning(s.agentState);
  return (
    <div class="pane">
      <h2>Automations</h2>
      <p class="dim">Live agent activity and the global emergency stop. Neelima never runs anything in the background by itself — no polling, no watchers unless a task is executing.</p>
      <div class="card">
        <div class="row-item">
          <span>Agent state:</span> <b>{s.agentState}</b>
          {running ? <button class="btn-no" onClick={() => cmd.taskStop()}>Emergency stop</button> : null}
        </div>
        {s.agentText ? <div class="row-item dim">{s.agentText}</div> : null}
      </div>
      <div class="card">
        <h3>Command output (live)</h3>
        {Object.keys(s.commandChunks).length === 0 ? <p class="dim">No commands have run in this session.</p> : null}
        {Object.entries(s.commandChunks).map(([id, out]) => (
          <pre class="tool-out" key={id}>[{id}] {out.slice(-3000)}</pre>
        ))}
      </div>
      <div class="card">
        <ExecutionHistory />
      </div>
      <div class="card">
        <h3>Checkpoints</h3>
        <button class="ghost" onClick={async () => { try { const result = await cmd.checkpointCreate("manual"); const skipped = result?.excluded?.length ? ` — not captured: ${result.excluded.join(", ")}` : ""; toast("success", `Checkpoint created: ${String(result.id ?? "saved").slice(0, 12)}${skipped}`); } catch (e) { toast("error", `Could not create checkpoint: ${String(e)}`); } }}>Create checkpoint now</button>
      </div>
    </div>
  );
}

export default AutomationsPane;
