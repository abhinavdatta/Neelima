import type { ModeSessionState } from "../modeState";
import { BackgroundCodingNotice } from "./BackgroundCodingNotice";
import ModeWindowControls from "./ModeWindowControls";

export function StudyMode({
  study,
  onChangeMode,
  onReturnToCoding,
  codingActivity,
}: {
  study: ModeSessionState["study"];
  onChangeMode: () => void;
  onReturnToCoding: () => void;
  codingActivity: "running" | "approval" | null;
}) {
  return (
    <main class="study-mode-surface" aria-labelledby="study-mode-title" data-study-route={study.route}>
      <header class="mode-surface-header">
        <div class="mode-drag-region" data-tauri-drag-region aria-hidden="true" />
        <div class="mode-brand"><span class="titlebar-mark" aria-hidden="true">N</span><span>Neelima</span><span class="mode-header-divider">/</span><span>Study Mode</span></div>
        <div class="mode-header-actions"><button class="mode-link-button" type="button" onClick={onChangeMode}>Change mode</button><ModeWindowControls /></div>
      </header>
      <div class="study-mode-content">
        <p class="mode-eyebrow">STUDY WORKSPACE</p>
        <h1 id="study-mode-title">Study Mode is selected</h1>
        <p class="study-mode-notice">This experience is being prepared. Study tools such as textbook libraries, notes, question banks, and study sessions are not available yet.</p>
        <p class="study-mode-separation">Your Coding workspace, editor, terminal, conversations, and approvals remain separate.</p>
      </div>
      {codingActivity ? <BackgroundCodingNotice activity={codingActivity} onReturn={onReturnToCoding} /> : null}
    </main>
  );
}

export default StudyMode;
