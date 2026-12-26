/** Detect the supported desktop WebViews without adding an OS-monitoring
 * plugin. iPadOS can report itself as macOS, so touch-enabled Mac user agents
 * are treated as mobile. */
export function isDesktopPlatform(nav: Pick<Navigator, "userAgent" | "platform" | "maxTouchPoints"> | undefined =
  typeof navigator === "undefined" ? undefined : navigator): boolean {
  if (!nav) return false;
  const ua = nav.userAgent || "";
  const platform = nav.platform || "";
  if (/Android|iPhone|iPad|iPod/i.test(ua) || /Android|iPhone|iPad|iPod/i.test(platform)) return false;
  if (/MacIntel/i.test(platform) && nav.maxTouchPoints > 1) return false;
  return /Windows|Win32|Win64|Linux|X11|Macintosh|MacIntel|MacPPC|Mac68K/i.test(`${ua} ${platform}`);
}

/** True only inside the Tauri desktop host. The @tauri-apps/api window
 *  functions read `window.__TAURI_INTERNALS__.metadata` during
 *  `getCurrentWindow()`, so in a plain browser (preview builds, the
 *  verification engine's Playwright smoke test) the call must be avoided —
 *  not caught after the fact. */
export function isTauriHost(): boolean {
  return typeof window !== "undefined"
    && !!(window as unknown as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__;
}

/** The operating system family the shell is running on.
 *
 * Navigation behaviour is chosen from this — never from the viewport width, a
 * CSS breakpoint, the display scale or the window size. A resized desktop
 * window still behaves like its OS, and a large tablet is never treated as a
 * desktop just because it has a big screen.
 */
export type PlatformOs = "windows" | "macos" | "linux" | "android" | "ios" | "other";

export function platformOs(nav: Pick<Navigator, "userAgent" | "platform" | "maxTouchPoints"> | undefined =
  typeof navigator === "undefined" ? undefined : navigator): PlatformOs {
  if (!nav) return "other";
  const ua = nav.userAgent || "";
  const platform = nav.platform || "";
  const both = `${ua} ${platform}`;
  if (/Android/i.test(both)) return "android";
  // iPhone/iPad/iPod, and iPadOS which deliberately reports MacIntel with
  // touch points (the same rule isDesktopPlatform uses).
  if (/iPhone|iPad|iPod/i.test(both)) return "ios";
  if (/MacIntel/i.test(platform) && nav.maxTouchPoints > 1) return "ios";
  if (/Windows|Win32|Win64/i.test(both)) return "windows";
  if (/Macintosh|MacIntel|MacPPC|Mac68K/i.test(both)) return "macos";
  if (/Linux|X11/i.test(both)) return "linux";
  return "other";
}

/** Windows Explorer keeps its taskbar one gesture away from the screen edge.
 * Only Windows desktop asks for that auto-hiding navigation here; macOS keeps
 * its always-visible desktop navigation and mobile OSes get no edge hover
 * trigger at all (there is no pointer to hover with). */
export function usesAutoHideNavigation(nav: Parameters<typeof platformOs>[0] =
  typeof navigator === "undefined" ? undefined : navigator): boolean {
  return platformOs(nav) === "windows";
}

/** Whether the app should draw its own minimize / maximize / close group.
 *
 * The decision belongs to the operating system, not the viewport: a narrow
 * window on Windows still has a desktop title bar to control, while Android and
 * iOS draw their own system chrome and expose no window commands to the app.
 * Mobile builds therefore render no window buttons at any width.
 */
export function showsWindowChrome(nav: Pick<Navigator, "userAgent" | "platform" | "maxTouchPoints"> | undefined =
  typeof navigator === "undefined" ? undefined : navigator): boolean {
  return isDesktopPlatform(nav);
}

/** Android and iOS get the touch-first Study experience. This is chosen from
 *  the runtime operating system, never from a desktop window's width. */
export function isMobilePlatform(nav: Pick<Navigator, "userAgent" | "platform" | "maxTouchPoints"> | undefined =
  typeof navigator === "undefined" ? undefined : navigator): boolean {
  const os = platformOs(nav);
  return os === "android" || os === "ios";
}
