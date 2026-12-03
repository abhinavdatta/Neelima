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
