import type { AppMode } from "../modeState";
import { t } from "../i18n";
import { isMobilePlatform } from "../platform";
import ModeWindowControls from "./ModeWindowControls";
import { Icon, type IconName } from "./Icon";

const MODE_ICONS: Record<AppMode, IconName> = { coding: "terminal", study: "book" };

function ChoiceCard({ mode, kicker, title, description, pending, onSelect, continue: isContinue }: {
  mode: AppMode;
  kicker: string;
  title: string;
  description: string;
  pending: boolean;
  onSelect: (mode: AppMode) => void;
  continue?: boolean;
}) {
  return (
    <button class={`mode-choice${isContinue ? " mode-choice-continue" : ""}`} type="button" disabled={pending} onClick={() => onSelect(mode)}>
      <span class="mode-choice-kicker">{kicker}</span>
      <span class="mode-choice-ttl-row">
        <span class="mode-choice-tile" aria-hidden="true"><Icon name={MODE_ICONS[mode]} size={17} /></span>
        <span class="mode-choice-title">{title}</span>
        <span class="mode-choice-go" aria-hidden="true"><Icon name="arrow-up-right" size={15} /></span>
      </span>
      <span class="mode-choice-description">{description}</span>
    </button>
  );
}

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
        <div class="mode-brand"><span class="titlebar-mark" aria-hidden="true">N</span><span>{t("app.name")}</span></div>
        <ModeWindowControls />
      </header>
      <div class="mode-selection-content">
        <p class="mode-eyebrow">{t("app.mode.eyebrow")}</p>
        <h1 id="mode-selection-title">{t("app.mode.question")}</h1>
        <p class="mode-intro">{t("app.mode.subtitle")}</p>

        {!mobile && codingActivity ? (
          <div class="mode-activity" role="status" aria-live="polite">
            <span class="mode-activity-copy">
              <Icon name={codingActivity === "approval" ? "alert" : "play"} size={14} />
              <span>{codingActivity === "approval" ? "A Coding task is waiting for your approval." : "A Coding task is continuing in the background."}</span>
            </span>
            <button type="button" onClick={onReturnToCoding}>{t("app.mode.returnToCoding")}</button>
          </div>
        ) : null}

        <div class="mode-choices">
          {mobile ? (
            <ChoiceCard mode="study" continue pending={pending} onSelect={onSelect}
              kicker={t("app.mode.study.eyebrow")}
              title={lastMode === "study" ? "Continue in Study Mode" : "Open Study Mode"}
              description="Read material, ask questions, review cards and keep track of study time." />
          ) : lastMode ? (
            <>
              <ChoiceCard mode={lastMode} continue pending={pending} onSelect={onSelect}
                kicker={t("app.mode.lastUsed")}
                title={`Continue in ${rememberedLabel}`}
                description={lastMode === "coding" ? "Return to your coding workspace and tasks" : "Return to your subjects, materials and study sessions"} />
              <ChoiceCard mode={lastMode === "coding" ? "study" : "coding"} pending={pending} onSelect={onSelect}
                kicker={t("app.mode.switchEyebrow")}
                title={`Open ${lastMode === "coding" ? "Study Mode" : "Coding Mode"}`}
                description={t("app.mode.chooseOther")} />
            </>
          ) : (
            <>
              <ChoiceCard mode="coding" pending={pending} onSelect={onSelect}
                kicker={t("app.mode.coding.eyebrow")}
                title={t("app.mode.coding.title")}
                description={t("app.mode.coding.desc")} />
              <ChoiceCard mode="study" pending={pending} onSelect={onSelect}
                kicker={t("app.mode.study.eyebrow")}
                title={t("app.mode.study.title")}
                description={t("app.mode.study.desc")} />
            </>
          )}
        </div>
        {pending ? <p class="mode-saving" role="status">{t("app.mode.saving")}</p> : null}
      </div>
    </main>
  );
}

export default ModeSelection;
