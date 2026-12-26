import { setState, useStore, toast } from "../store";
import { t } from "../i18n";
import { cmd } from "../tauri";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { Icon } from "./Icon";
import { isAgentRunning } from "../agentState";
import { titlebarContext, workspaceName } from "../shell";
import { showsWindowChrome } from "../platform";
import { LiquidGlassLayer } from "./LiquidGlassLayer";

export function TitleBar({ onReturnToModeSelection }: { onReturnToModeSelection?: () => void } = {}) {
  const s = useStore();
  const context = titlebarContext({
    view: s.view,
    workspaceName: workspaceName(s.activeWorkspacePath),
    openTaskTitle: s.openTask?.title ?? null,
  });
  const running = isAgentRunning(s.agentState);
  // Desktop shells get the native window group. Mobile OSes already own those
  // controls, so they are not rendered there — an OS decision, not a width one.
  const windowChrome = showsWindowChrome();

  return (
    <header class="titlebar">
      <LiquidGlassLayer theme={s.settings?.theme} />
      <div class="titlebar-drag-region" data-tauri-drag-region aria-hidden="true" />
      <div class="topbar-left">
        {/* Static identity. This used to be a Settings button whose mark was the
            gear glyph, so the app name read as a second, duplicated control next
            to the rail's own gear. The rail keeps the only Settings trigger. */}
        <span class="titlebar-brand" title={t("app.name")}>
          <span class="titlebar-mark" aria-hidden="true">N</span>
          <span class="titlebar-wordmark">{t("app.name")}</span>
        </span>
      </div>
      <div class="topbar-context" title={context}>{context}</div>
      <div class="topbar-right">
        {onReturnToModeSelection ? <button class="mode-switch-control" type="button" onClick={onReturnToModeSelection}>{t("title.changeMode")}</button> : null}
        {running ? <button class="topbar-stop" onClick={() => cmd.taskStop().catch((e) => toast("error", String(e)))}>{t("title.stop")}</button> : null}
        <button
          class="window-button terminal-control"
          title={s.terminalOpen ? "Hide terminal" : "Show terminal"}
          aria-label={s.terminalOpen ? "Hide terminal" : "Show terminal"}
          aria-pressed={s.terminalOpen}
          onClick={() => setState({ terminalOpen: !s.terminalOpen })}
        >
          <Icon name="terminal" size={15} />
        </button>
        {windowChrome ? <>
          <span class="topbar-separator" aria-hidden="true" />
          <button class="window-button" title={t("title.minimize")} aria-label={t("title.minimize")} onClick={() => windowAction("minimize")}><Icon name="minimize" size={15} /></button>
          <button class="window-button" title={t("title.maximize")} aria-label={t("title.maximizeRestore")} onClick={() => windowAction("toggleMaximize")}><Icon name="maximize" size={15} /></button>
          <button class="window-button window-close" title={t("title.close")} aria-label={t("title.closeWindow")} onClick={() => windowAction("close")}><Icon name="close" size={15} /></button>
        </> : null}
      </div>
    </header>
  );
}

function windowAction(action: "minimize" | "toggleMaximize" | "close") {
  try {
    const win = getCurrentWindow();
    const result = action === "minimize" ? win.minimize() : action === "toggleMaximize" ? win.toggleMaximize() : win.close();
    result.catch((error) => toast("error", `Window ${action} failed: ${String(error)}`));
  } catch (error) {
    toast("error", `Window ${action} is available only inside the Neelima desktop app: ${String(error)}`);
  }
}

export default TitleBar;
