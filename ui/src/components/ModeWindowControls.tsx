import { getCurrentWindow } from "@tauri-apps/api/window";
import { Icon } from "./Icon";
import { showsWindowChrome } from "../platform";

export function ModeWindowControls() {
  // Mobile OSes own the window chrome; rendering a second set would duplicate
  // system controls and call commands the platform does not expose.
  if (!showsWindowChrome()) return null;
  const action = (name: "minimize" | "toggleMaximize" | "close") => {
    try {
      const win = getCurrentWindow();
      const result = name === "minimize" ? win.minimize() : name === "toggleMaximize" ? win.toggleMaximize() : win.close();
      result.catch((error) => console.error(`Window ${name} failed`, error));
    } catch (error) {
      console.error(`Window ${name} is unavailable`, error);
    }
  };
  // Same markup as TitleBar's window group: identical 30 px hit targets, 15 px
  // glyphs and close-hover treatment, so the chrome does not change shape when
  // the user leaves Coding mode.
  return (
    <div class="mode-window-controls" aria-label="Window controls">
      <button class="window-button" type="button" aria-label="Minimize" title="Minimize" onClick={() => action("minimize")}><Icon name="minimize" size={15} /></button>
      <button class="window-button" type="button" aria-label="Maximize or restore" title="Maximize or restore" onClick={() => action("toggleMaximize")}><Icon name="maximize" size={15} /></button>
      <button class="window-button window-close" type="button" aria-label="Close window" title="Close window" onClick={() => action("close")}><Icon name="close" size={15} /></button>
    </div>
  );
}

export default ModeWindowControls;
