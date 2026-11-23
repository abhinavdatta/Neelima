export function BackgroundCodingNotice({
  activity,
  onReturn,
}: {
  activity: "running" | "approval";
  onReturn: () => void;
}) {
  return (
    <aside class="background-coding-notice" role="status" aria-live="polite">
      <span>{activity === "approval" ? "A Coding task needs your approval." : "A Coding task is still running."}</span>
      <button type="button" onClick={onReturn}>Return to Coding</button>
    </aside>
  );
}

export default BackgroundCodingNotice;
