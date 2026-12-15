import type { AppMode } from "../modeState";
import { isMobilePlatform } from "../platform";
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
  // Native mobile builds expose Study Mode only. Coding workspaces, terminals
  // and agent tasks stay on desktop, so mobile never offers the Coding choice.
  const mobile = isMobilePlatform();
  return (
    <main class="mode-selection" aria-labelledby="mode-selection-title">
      {/* The mode surfaces carry the same 48 px header band as the Coding
          shell: brand left, window controls right. It stays out of the centred
          content so it reads as chrome instead of floating over the canvas. */}
      <header class="mode-selection-header">
        <div class="mode-drag-region" data-tauri-drag-region aria-hidden="true" />
        <div class="mode-brand"><span class="titlebar-mark" aria-hidden="true">N</span><span>Neelima</span></div>
        <ModeWindowControls />
      </header>
      <div class="mode-selection-content">
        <p class="mode-eyebrow">CHOOSE YOUR WORKSPACE</p>
        <h1 id="mode-selection-title">How would you like to work today?</h1>
        <p class="mode-intro">Choose an experience. Your work stays separate, while Neelima’s shared provider settings remain available across modes.</p>

        {!mobile && codingActivity ? (
          <div class="mode-activity" role="status" aria-live="polite">
            <span>{codingActivity === "approval" ? "A Coding task is waiting for your approval." : "A Coding task is continuing in the background."}</span>
            <button type="button" onClick={onReturnToCoding}>Return to Coding</button>
          </div>
        ) : null}

        <div class="mode-choices">
          {mobile ? (
            <button class="mode-choice mode-choice-continue" type="button" disabled={pending} onClick={() => onSelect("study")}>
              <span class="mode-choice-kicker">LEARN AND REVIEW</span>
              <span class="mode-choice-title">{lastMode === "study" ? "Continue in Study Mode" : "Open Study Mode"}</span>
              <span class="mode-choice-description">Read material, ask questions, review cards and keep track of study time.</span>
            </button>
          ) : lastMode ? (
            <>
              <button class="mode-choice mode-choice-continue" type="button" disabled={pending} onClick={() => onSelect(lastMode)}>
                <span class="mode-choice-kicker">LAST USED</span>
                <span class="mode-choice-title">Continue in {rememberedLabel}</span>
                <span class="mode-choice-description">Return to your {lastMode === "coding" ? "coding workspace and tasks" : "subjects, materials and study sessions"}.</span>
              </button>
              <button class="mode-choice" type="button" disabled={pending} onClick={() => onSelect(lastMode === "coding" ? "study" : "coding")}>
                <span class="mode-choice-kicker">SWITCH EXPERIENCE</span>
                <span class="mode-choice-title">Open {lastMode === "coding" ? "Study Mode" : "Coding Mode"}</span>
                <span class="mode-choice-description">Choose the other Neelima workspace.</span>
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
                <span class="mode-choice-description">Group material by subject, read it in one place, and keep a simple record of your study time.</span>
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
