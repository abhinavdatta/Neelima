// Application-wide desktop status bar.
//
// It is a real layout row at the bottom of the shell, not a floating footer:
// the titlebar stays fixed, content scrolls in its own panes, and this bar
// always occupies its 26px. Every value comes from live store state; nothing
// here is simulated, and a missing fact is omitted rather than invented.
import { useStore } from "../store";
import { t } from "../i18n";
import { workspaceName, viewLabel } from "../shell";
import { Icon } from "./Icon";
import { LiquidGlassLayer } from "./LiquidGlassLayer";
import { normalizeBrowserAi } from "../aiq/browserAi";
import {
  editorPositionText,
  languageLabel,
  providerLabel,
  taskActivityLabel,
  terminalStateLabel,
} from "../statusBar";

export function StatusBar() {
  const s = useStore();
  const project = workspaceName(s.activeWorkspacePath);
  const cursor = s.view === "files" && s.editorCursor && s.editorCursor.path === s.editorActivePath
    ? s.editorCursor
    : null;
  const task = taskActivityLabel(s.agentState, s.pendingCalls.length);
  const provider = providerLabel(s.providerSelected, s.providers, s.settings);
  const terminal = terminalStateLabel(s.terminalState, s.terminalOpen);
  // AIQ-4C: persistent, state-driven browser-AI indicator. Shown whenever a
  // web provider is the selected target and the integration is connected —
  // with the emergency stop state shown honestly ("halted"), never hidden.
  const browserAi = normalizeBrowserAi(s.settings?.browser_ai);
  const browserAiActive = s.providerSelected.startsWith("web:")
    && browserAi.connect_provider
    && !browserAi.emergency_stop;
  const browserAiHalted = s.providerSelected.startsWith("web:") && browserAi.emergency_stop;

  return (
    <footer class="status-bar" aria-label={t("status.applicationStatus")}>
      <LiquidGlassLayer theme={s.settings?.theme} />
      <div class="status-group status-left">
        <span class="status-item status-project" title={s.activeWorkspacePath ?? "No project folder selected"}>
          <Icon name="folder" size={12} />
          <span>{project ?? "No project"}</span>
        </span>
        <span class="status-item status-view">{viewLabel(s.view)}</span>
        {browserAiActive ? (
          <span class="status-item status-activity status-running" role="status" title="Browser AI integration active (selected target is a web provider; consent granted)">
            <span class="status-dot" aria-hidden="true" />
            Browser AI active
          </span>
        ) : null}
        {browserAiHalted ? (
          <span class="status-item status-activity status-error" role="alert" title="Browser AI emergency stop is active — every browser-AI action is refused">
            <span class="status-dot" aria-hidden="true" />
            Browser AI halted
          </span>
        ) : null}
      </div>
      <div class="status-group status-right">
        {task ? (
          <span class={`status-item status-activity status-${s.agentState}`} role="status" aria-live="polite">
            <span class="status-dot" aria-hidden="true" />
            {task}
          </span>
        ) : null}
        {provider ? <span class="status-item" title={`Provider: ${provider}`}>{provider}</span> : null}
        {terminal ? <span class="status-item status-terminal">{terminal}</span> : null}
        {cursor ? (
          <>
            <span class="status-item status-language" title={s.editorActivePath}>{languageLabel(cursor.path)}</span>
            <span class="status-item status-position">{editorPositionText(cursor.line, cursor.column)}</span>
          </>
        ) : null}
        <span class="status-item status-encoding">UTF-8</span>
      </div>
    </footer>
  );
}

export default StatusBar;
