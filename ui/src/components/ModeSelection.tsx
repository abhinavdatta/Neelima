import type { AppMode } from "../modeState";
import ModeWindowControls from "./ModeWindowControls";

export function ModeSelection({
  lastMode,
  pending,
  onSelect,
  onReturnToCoding,
  codingActivity,
}: {
  lastMode: AppMode | null;
  pending: boolean;
  onSelect: (mode: AppMode) => void;
  onReturnToCoding: () => void;
  codingActivity: "running" | "approval" | null;
}) {
  const rememberedLabel = lastMode === "coding" ? "Coding Mode" : "Study Mode";
  return (
    <main class="mode-selection" aria-labelledby="mode-selection-title">
      <div class="mode-selection-content">
        <div class="mode-selection-header"><div class="mode-drag-region" data-tauri-drag-region aria-hidden="true" /><div class="mode-brand"><span class="titlebar-mark" aria-hidden="true">N</span><span>Neelima</span></div><ModeWindowControls /></div>
        <p class="mode-eyebrow">CHOOSE YOUR WORKSPACE</p>
        <h1 id="mode-selection-title">How would you like to work today?</h1>
        <p class="mode-intro">Choose an experience. Your work stays separate, while Neelima’s shared provider settings remain available across modes.</p>

        {codingActivity ? (
          <div class="mode-activity" role="status" aria-live="polite">
            <span>{codingActivity === "approval" ? "A Coding task is waiting for your approval." : "A Coding task is continuing in the background."}</span>
            <button type="button" onClick={onReturnToCoding}>Return to Coding</button>
          </div>
        ) : null}

        <div class="mode-choices">
          {lastMode ? (
            <>
              <button class="mode-choice mode-choice-continue" type="button" disabled={pending} onClick={() => onSelect(lastMode)}>
                <span class="mode-choice-kicker">LAST USED</span>
                <span class="mode-choice-title">Continue in {rememberedLabel}</span>
                <span class="mode-choice-description">Return to your {lastMode === "coding" ? "coding workspace and tasks" : "Study Mode surface"}.</span>
                {lastMode === "study" ? <span class="mode-unavailable-note">Study capabilities are not implemented yet.</span> : null}
              </button>
              <button class="mode-choice" type="button" disabled={pending} onClick={() => onSelect(lastMode === "coding" ? "study" : "coding")}>
                <span class="mode-choice-kicker">SWITCH EXPERIENCE</span>
                <span class="mode-choice-title">Open {lastMode === "coding" ? "Study Mode" : "Coding Mode"}</span>
                <span class="mode-choice-description">Choose the other Neelima workspace.</span>
                {lastMode === "coding" ? <span class="mode-unavailable-note">Study capabilities are not implemented yet.</span> : null}
              </button>
            </>
          ) : (
            <>
              <button class="mode-choice" type="button" disabled={pending} onClick={() => onSelect("coding")}>
                <span class="mode-choice-kicker">BUILD AND CREATE</span>
                <span class="mode-choice-title">Coding Mode</span>
                <span class="mode-choice-description">Work with your projects, files, AI coding agent, and terminal.</span>
              </button>
              <button class="mode-choice" type="button" disabled={pending} onClick={() => onSelect("study")}>
                <span class="mode-choice-kicker">LEARN AND REVIEW</span>
                <span class="mode-choice-title">Study Mode</span>
                <span class="mode-choice-description">A separate learning workspace is planned for a future checkpoint.</span>
                <span class="mode-unavailable-note">Study tools are not implemented yet.</span>
              </button>
            </>
          )}
        </div>
        {pending ? <p class="mode-saving" role="status">Saving your choice…</p> : null}
      </div>
    </main>
  );
}

export default ModeSelection;
