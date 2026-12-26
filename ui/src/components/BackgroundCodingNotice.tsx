import { t } from "../i18n";

export function BackgroundCodingNotice({
  activity,
  onReturn,
}: {
  activity: "running" | "approval";
  onReturn: () => void;
}) {
  return (
    <div class="background-coding-notice" role="status" aria-live="polite">
      <span>{activity === "approval" ? "A Coding task needs your approval." : "A Coding task is still running."}</span>
      <button type="button" onClick={onReturn}>{t("home.returnToCoding")}</button>
    </div>
  );
}

export default BackgroundCodingNotice;
