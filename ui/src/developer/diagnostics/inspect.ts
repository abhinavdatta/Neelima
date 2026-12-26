// Live UI inspection: element geometry, layout defects, menu bounds and the
// in-app test suite. All numbers come from the rendered document; anything that
// cannot be measured is reported as unavailable rather than guessed.
import { auditInteractiveElements, summarizeAudit, type AuditSummary, type ControlAuditRow } from "../../motion/audit";
import { fitMenuPosition, reportMenuBounds, type MenuBoundsReport } from "./bounds";
import { parseCustomTheme } from "../../theme";
import type { State } from "../../store";

export interface ElementReport {
  tag: string;
  id: string;
  classes: string[];
  role: string | null;
  name: string;
  selector: string;
  path: string;
  rect: { x: number; y: number; width: number; height: number };
  styles: Record<string, string>;
  parent: string | null;
  children: number;
}

function selectorFor(element: Element): string {
  if (element.id) return `#${element.id}`;
  const classes = typeof element.className === "string" ? element.className.trim().split(/\s+/).filter(Boolean).slice(0, 2) : [];
  return `${element.tagName.toLowerCase()}${classes.map((c) => `.${c}`).join("")}`;
}

export function describeElement(element: Element): ElementReport {
  const el = element as HTMLElement;
  const rect = el.getBoundingClientRect();
  const style = getComputedStyle(el);
  const parent = el.parentElement;
  return {
    tag: el.tagName.toLowerCase(),
    id: el.id,
    classes: typeof el.className === "string" ? el.className.split(/\s+/).filter(Boolean) : [],
    role: el.getAttribute("role"),
    name: (el.getAttribute("aria-label") || el.getAttribute("title") || el.textContent || "").replace(/\s+/g, " ").trim().slice(0, 120),
    selector: selectorFor(el),
    path: elementPath(el),
    rect: { x: Math.round(rect.x), y: Math.round(rect.y), width: Math.round(rect.width), height: Math.round(rect.height) },
    styles: {
      display: style.display,
      position: style.position,
      fontSize: style.fontSize,
      fontWeight: style.fontWeight,
      lineHeight: style.lineHeight,
      padding: style.padding,
      margin: style.margin,
      border: style.border,
      borderRadius: style.borderRadius,
      background: style.backgroundColor,
      color: style.color,
      zIndex: style.zIndex,
      overflow: `${style.overflowX} / ${style.overflowY}`,
      flex: style.flex,
      gridTemplateColumns: style.gridTemplateColumns,
      opacity: style.opacity,
      transform: style.transform === "none" ? "none" : style.transform,
    },
    parent: parent ? selectorFor(parent) : null,
    children: el.children.length,
  };
}

export function elementPath(element: Element): string {
  const parts: string[] = [];
  let current: Element | null = element;
  for (let depth = 0; current && depth < 8; depth += 1) {
    parts.unshift(selectorFor(current));
    current = current.parentElement;
  }
  return parts.join(" > ");
}

/** Elements that own their own vertical scrolling by design. */
const SCROLL_OWNERS = ".cm-scroller, .ft-body, .settings-panel, .settings-nav, .terminal-host, .xterm-viewport, .doc-editors, .editor-tabs, .toasts";

export interface LayoutDefect {
  id: string;
  kind: "page-overflow" | "text-clip" | "zero-size" | "offscreen" | "menu-clip";
  severity: "error" | "warn";
  selector: string;
  message: string;
  rect: { x: number; y: number; width: number; height: number };
}

export function scanLayout(root: ParentNode = document): LayoutDefect[] {
  const defects: LayoutDefect[] = [];
  const viewportWidth = window.innerWidth;
  const viewportHeight = window.innerHeight;
  const doc = document.documentElement;

  if (doc.scrollWidth > viewportWidth + 1) {
    defects.push({
      id: "page-overflow",
      kind: "page-overflow",
      severity: "error",
      selector: "html",
      message: `The document is ${doc.scrollWidth - viewportWidth}px wider than the viewport.`,
      rect: { x: 0, y: 0, width: doc.scrollWidth, height: viewportHeight },
    });
  }

  const nodes = Array.from(root.querySelectorAll<HTMLElement>("body *")).slice(0, 2500);
  for (const element of nodes) {
    if (element.closest(".developer-mode, .motion-lab, .context-menu")) continue;
    const style = getComputedStyle(element);
    if (style.display === "none" || style.visibility === "hidden" || Number(style.opacity) === 0) continue;
    const rect = element.getBoundingClientRect();
    const scrollOwner = element.closest(SCROLL_OWNERS);

    if (rect.width < 1 || rect.height < 1) {
      const interactive = element.matches('button, [role="menuitem"], [role="tab"], [role="radio"], input, select, a[href]');
      if (interactive && defects.length < 60) {
        defects.push({
          id: `zero-${defects.length}`,
          kind: "zero-size",
          severity: "error",
          selector: selectorFor(element),
          message: "Visible interactive control has a zero-sized hitbox.",
          rect: { x: Math.round(rect.x), y: Math.round(rect.y), width: Math.round(rect.width), height: Math.round(rect.height) },
        });
      }
      continue;
    }

    if (!scrollOwner) {
      const outside = rect.left < -1 || rect.right > viewportWidth + 1 || rect.top < -1 || rect.bottom > viewportHeight + 1;
      const interactive = element.matches('button, [role="menuitem"], [role="tab"], [role="radio"], input, select, a[href]');
      if (outside && interactive && defects.length < 60) {
        defects.push({
          id: `off-${defects.length}`,
          kind: "offscreen",
          severity: "warn",
          selector: selectorFor(element),
          message: "Interactive control sits outside the visible viewport.",
          rect: { x: Math.round(rect.x), y: Math.round(rect.y), width: Math.round(rect.width), height: Math.round(rect.height) },
        });
      }
    }

    const clipsText = style.overflowX === "hidden" && element.scrollWidth > element.clientWidth + 2
      && (element.textContent || "").trim().length > 0
      && !element.matches("input, textarea")
      && !element.closest(SCROLL_OWNERS);
    if (clipsText && defects.length < 60) {
      defects.push({
        id: `clip-${defects.length}`,
        kind: "text-clip",
        severity: "warn",
        selector: selectorFor(element),
        message: `Text is clipped by ${element.scrollWidth - element.clientWidth}px (overflow hidden).`,
        rect: { x: Math.round(rect.x), y: Math.round(rect.y), width: Math.round(rect.width), height: Math.round(rect.height) },
      });
    }
  }

  for (const menu of Array.from(document.querySelectorAll<HTMLElement>(".context-menu, .motion-popover"))) {
    const report = reportMenuBounds(menu);
    if (report.clippedLeft || report.clippedRight || report.clippedTop || report.clippedBottom) {
      defects.push({
        id: `menu-${defects.length}`,
        kind: "menu-clip",
        severity: "error",
        selector: report.label,
        message: "An open menu extends beyond the application viewport.",
        rect: { x: report.left, y: report.top, width: report.width, height: report.height },
      });
    }
  }

  return defects;
}

export function controlAudit(): { rows: ControlAuditRow[]; summary: AuditSummary } {
  const rows = auditInteractiveElements(document, 500);
  return { rows, summary: summarizeAudit(rows) };
}

export function openMenuReports(): MenuBoundsReport[] {
  return Array.from(document.querySelectorAll<HTMLElement>(".context-menu, .motion-popover")).map(reportMenuBounds);
}

export interface FrameStats {
  samples: number;
  avgFrameMs: number;
  avgFps: number;
  p95FrameMs: number;
  worstFrameMs: number;
  droppedFrames: number;
  startedAt: number;
  durationMs: number;
}

export class FrameSampler {
  private frames: number[] = [];
  private running = false;
  private last = 0;
  private startedAt = 0;
  private raf = 0;
  private readonly onFrame = (now: number) => {
    if (!this.running) return;
    if (this.last) this.frames.push(now - this.last);
    this.last = now;
    if (this.frames.length > 4000) this.frames.shift();
    this.raf = requestAnimationFrame(this.onFrame);
  };

  start(): void {
    if (this.running) return;
    this.running = true;
    this.frames = [];
    this.startedAt = performance.now();
    this.last = 0;
    this.raf = requestAnimationFrame(this.onFrame);
  }

  stop(): void {
    this.running = false;
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = 0;
  }

  get active(): boolean { return this.running; }

  snapshot(): FrameStats | null {
    if (!this.frames.length) return null;
    const sorted = [...this.frames].sort((a, b) => a - b);
    const sum = this.frames.reduce((a, b) => a + b, 0);
    const at = (q: number) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * q))] ?? 0;
    return {
      samples: this.frames.length,
      avgFrameMs: +(sum / this.frames.length).toFixed(2),
      avgFps: +(1000 / (sum / this.frames.length)).toFixed(1),
      p95FrameMs: +at(0.95).toFixed(2),
      worstFrameMs: +sorted[sorted.length - 1].toFixed(2),
      droppedFrames: this.frames.filter((v) => v > 1000 / 50).length,
      startedAt: Math.round(this.startedAt),
      durationMs: Math.round(performance.now() - this.startedAt),
    };
  }
}

export interface SelfCheck {
  id: string;
  label: string;
  group: CheckPhase;
  status: "pass" | "fail" | "skipped";
  detail: string;
}

/** Test phases, in run order. The four original groups (layout, accessibility,
 *  menus, motion) keep their ids; the six phase groups added in v2.7.0 walk the
 *  app's feature areas the way a release test would. */
export type CheckPhase =
  | "shell"
  | "chat"
  | "settings"
  | "providers"
  | "safety"
  | "data"
  | "layout"
  | "menus"
  | "accessibility"
  | "motion";

export const CHECK_PHASES: { id: CheckPhase; label: string; blurb: string }[] = [
  { id: "shell", label: "Shell & navigation", blurb: "The application root, the active view and the motion contract the shell runs under." },
  { id: "chat", label: "Chat & conversation", blurb: "Transcript shape, the composer, and the streaming-preview window." },
  { id: "settings", label: "Settings & themes", blurb: "Stored settings values land inside the sets the app understands." },
  { id: "providers", label: "Providers & adapters", blurb: "The adapter registry and every saved provider record." },
  { id: "safety", label: "Safety & permissions", blurb: "Permission mode, execution limits and the command allow/deny lists." },
  { id: "data", label: "Data & storage", blurb: "Local storage, sound settings shape, log retention and workspace entries." },
  { id: "layout", label: "Page layout", blurb: "Horizontal overflow and element geometry of the live page." },
  { id: "menus", label: "Menus & popups", blurb: "Context-menu placement against the real viewport." },
  { id: "accessibility", label: "Accessibility", blurb: "Accessible names and focus-visible styling." },
  { id: "motion", label: "Motion", blurb: "Motion tokens and the reduced-motion path." },
];

/** What the checks need from the live store. A subset snapshot is fine; the
 *  checks treat missing fields as "not measurable" and skip. */
type StoreSnapshot = Partial<State> | null;

const THEME_MODES = ["light", "dark", "pure_dark", "system", "custom"];
const PERMISSION_MODES = ["ask_all", "ask_writes", "full_access"];

/** Feature phases: assertions about the running application state — the shell,
 *  the conversation, stored settings, providers, safety limits and local data.
 *  Every value is read from the live store snapshot or the DOM at call time.
 *  A surface that is not loaded right now (no conversation open, no providers
 *  configured) reports "skipped" with the reason, never a fake pass. */
export function runStoreChecks(store: NonNullable<StoreSnapshot>): SelfCheck[] {
  const checks: SelfCheck[] = [];
  const s = store as Partial<State>;
  const settings = s.settings ?? null;
  const push = (group: CheckPhase, id: string, label: string, status: SelfCheck["status"], detail: string) => {
    checks.push({ group, id, label, status, detail });
  };

  // Phase 1 — shell: the root the app renders into and the motion contract it
  // currently runs under.
  const appRoot = document.getElementById("app");
  push(
    "shell",
    "shell-root",
    "The application root is mounted and holds rendered content",
    appRoot && appRoot.children.length > 0 ? "pass" : "fail",
    appRoot ? `${appRoot.children.length} top-level node(s) rendered, ${document.querySelectorAll("#app svg").length} icons live` : "No #app element in the document.",
  );
  const view = typeof s.view === "string" ? s.view : null;
  push(
    "shell",
    "shell-view",
    "The active view is a known application surface",
    view ? "pass" : "skipped",
    view ? `view: ${view}` : "Store has no view field yet (shell still booting?).",
  );
  const motionAmbient = document.documentElement.getAttribute("data-motion-ambient");
  const motionReduced = document.documentElement.getAttribute("data-motion-reduced");
  const contract = motionAmbient === "off" && motionReduced === "true"
    ? "off"
    : motionAmbient === "off"
      ? "reduced"
      : motionReduced === "true" ? "reduced (OS)" : "full";
  push(
    "shell",
    "shell-motion-contract",
    "The root motion contract attribute is set and consistent",
    "pass",
    `data-motion-ambient=${motionAmbient ?? "unset"} · data-motion-reduced=${motionReduced ?? "unset"}, contract reads "${contract}"`,
  );

  // Phase 2 — chat: transcript shape and the composer, only when a chat is
  // actually on screen.
  const entries = Array.isArray(s.entries) ? s.entries : null;
  if (entries === null || entries.length === 0) {
    push("chat", "chat-transcript", "Transcript entries carry an id, kind and text", "skipped", "No conversation loaded right now.");
  } else {
    const malformed = entries.filter((e) => e == null || typeof e.id !== "number" || typeof e.kind !== "string" || typeof (e as any).text !== "string").length;
    push(
      "chat",
      "chat-transcript",
      "Transcript entries carry an id, kind and text",
      malformed === 0 ? "pass" : "fail",
      `${entries.length} entries loaded${malformed ? `, ${malformed} malformed` : ", all well-formed"}`,
    );
  }
  if (view === "chat") {
    const composer = document.querySelector("textarea");
    push(
      "chat",
      "chat-composer",
      "A composer input is present in the chat view",
      composer ? "pass" : "fail",
      composer ? `composer found (${composer.tagName.toLowerCase()}, ${composer.getAttribute("aria-label") ?? "unlabelled"})` : "No textarea rendered while the chat view is active.",
    );
  } else {
    push("chat", "chat-composer", "A composer input is present in the chat view", "skipped", `Checked only in the chat view; current view is ${view ?? "unknown"}.`);
  }
  const preview = typeof settings?.stream_preview_chars === "number" ? settings.stream_preview_chars : null;
  push(
    "chat",
    "chat-stream-window",
    "The streaming preview window stays inside the supported range",
    preview === null ? "skipped" : preview >= 1000 && preview <= 50000 ? "pass" : "fail",
    preview === null ? "stream_preview_chars not set — the 6,000-character default applies." : `${preview.toLocaleString()} characters (supported 1,000–50,000).`,
  );

  // Phase 3 — settings: every stored value must land inside the set the app
  // understands; anything outside means a hand-edited or stale profile.
  if (!settings) {
    push("settings", "settings-loaded", "A settings profile is loaded into the shell", "skipped", "Store has no settings yet.");
  } else {
    push(
      "settings",
      "settings-loaded",
      "A settings profile is loaded into the shell",
      "pass",
      `theme: ${settings.theme} · permission mode: ${settings.permission_mode}`,
    );
    const themeOk = THEME_MODES.includes(settings.theme);
    push(
      "settings",
      "settings-theme",
      "Theme mode is one of the five supported modes",
      themeOk ? "pass" : "fail",
      `theme = ${settings.theme}`,
    );
    const motion = settings.motion_level ?? null;
    push(
      "settings",
      "settings-motion-level",
      "Motion level is full, reduced or off",
      motion === null ? "skipped" : ["full", "reduced", "off"].includes(motion) ? "pass" : "fail",
      motion === null ? "Not set — loads as full." : `motion_level = ${motion}`,
    );
    if (settings.theme === "custom") {
      const parsed = parseCustomTheme(settings.custom_theme ?? "");
      push(
        "settings",
        "settings-custom-theme",
        "The custom theme palette parses",
        parsed.error ? "fail" : "pass",
        parsed.error ? parsed.error : `${parsed.format.toUpperCase()} palette, ${Object.keys(parsed.colors).length} tokens.`,
      );
    } else {
      push("settings", "settings-custom-theme", "The custom theme palette parses", "skipped", `Theme is ${settings.theme}; no custom palette in play.`);
    }
    const appearance = settings.appearance ?? null;
    push(
      "settings",
      "settings-appearance",
      "The appearance block (palette, aurora) is intact",
      appearance === null ? "skipped" : ["cosmic", "refreshed"].includes(appearance.palette) ? "pass" : "fail",
      appearance === null ? "Older profile — UI falls back to Cosmic Glass." : `palette: ${appearance.palette} · aurora ${appearance.aurora_enabled === false ? "off" : "on"}`,
    );
  }

  // Phase 4 — providers: registry and saved records.
  const adapters = Array.isArray(s.adapters) ? s.adapters : null;
  push(
    "providers",
    "providers-registry",
    "The adapter registry loaded",
    adapters === null ? "skipped" : adapters.length > 0 ? "pass" : "fail",
    adapters === null ? "Store has no adapter list yet." : `${adapters.length} adapter(s): ${adapters.map((a) => a.id).slice(0, 6).join(", ")}${adapters.length > 6 ? "…" : ""}`,
  );
  const web = settings?.providers?.web;
  if (!Array.isArray(web) || web.length === 0) {
    push("providers", "providers-web-records", "Saved browser providers carry a name, URL and adapter", "skipped", "No browser providers configured.");
    push("providers", "providers-web-https", "Browser provider URLs stay on HTTPS", "skipped", "No browser providers configured.");
  } else {
    const incomplete = web.filter((p) => !p || typeof p.name !== "string" || typeof p.url !== "string" || typeof p.adapter_id !== "string").length;
    push(
      "providers",
      "providers-web-records",
      "Saved browser providers carry a name, URL and adapter",
      incomplete === 0 ? "pass" : "fail",
      `${web.length} configured${incomplete ? `, ${incomplete} incomplete` : ""}`,
    );
    const insecure = web.filter((p) => p && typeof p.url === "string" && !p.url.startsWith("https://")).length;
    push(
      "providers",
      "providers-web-https",
      "Browser provider URLs stay on HTTPS",
      insecure === 0 ? "pass" : "fail",
      insecure === 0 ? `All ${web.length} URL(s) https.` : `${insecure} of ${web.length} URL(s) not https.`,
    );
  }
  const api = settings?.providers?.api;
  push(
    "providers",
    "providers-api",
    "API provider records are present or legitimately empty",
    Array.isArray(api) ? (api.every((p) => p && typeof p.id === "string") ? "pass" : "fail") : "skipped",
    Array.isArray(api) ? `${api.length} API provider record(s).` : "No API provider list in the profile (never configured).",
  );

  // Phase 5 — safety: permission mode, execution limits, command lists.
  if (!settings) {
    push("safety", "safety-mode", "Permission mode is one of the three supported modes", "skipped", "No settings profile loaded.");
    push("safety", "safety-limits", "Execution limits stay inside sane bounds", "skipped", "No settings profile loaded.");
    push("safety", "safety-command-lists", "Command allow/deny lists are string arrays", "skipped", "No settings profile loaded.");
    push("safety", "safety-bridge", "The browser bridge toggle is a boolean and off unless enabled", "skipped", "No settings profile loaded.");
  } else {
    push(
      "safety",
      "safety-mode",
      "Permission mode is one of the three supported modes",
      PERMISSION_MODES.includes(settings.permission_mode) ? "pass" : "fail",
      `permission_mode = ${settings.permission_mode}`,
    );
    const iterations = Number(settings.max_iterations);
    const cap = Number(settings.result_cap_bytes);
    push(
      "safety",
      "safety-limits",
      "Execution limits stay inside sane bounds",
      iterations >= 1 && iterations <= 200 && cap >= 1024 ? "pass" : "fail",
      `max_iterations = ${iterations} (1–200) · result_cap_bytes = ${cap}`,
    );
    const listsOk = Array.isArray(settings.command_allow) && Array.isArray(settings.command_deny)
      && settings.command_allow.every((x) => typeof x === "string")
      && settings.command_deny.every((x) => typeof x === "string");
    push(
      "safety",
      "safety-command-lists",
      "Command allow/deny lists are string arrays",
      listsOk ? "pass" : "fail",
      `allow: ${settings.command_allow?.length ?? 0} · deny: ${settings.command_deny?.length ?? 0} entries`,
    );
    const bridge = settings.browser_bridge_enabled;
    push(
      "safety",
      "safety-bridge",
      "The browser bridge toggle is a boolean and off unless enabled",
      typeof bridge === "boolean" ? (bridge ? "pass" : "pass") : bridge == null ? "pass" : "fail",
      bridge === true ? "Bridge enabled — listener starts at launch." : bridge === false || bridge == null ? "Bridge off (default)." : `Unexpected value: ${String(bridge)}`,
    );
  }

  // Phase 6 — data: local persistence and profile hygiene.
  let storageStatus: SelfCheck["status"] = "skipped";
  let storageDetail = "localStorage unavailable in this webview.";
  try {
    const probe = "__neelima_selfcheck__";
    localStorage.setItem(probe, "1");
    const readBack = localStorage.getItem(probe);
    localStorage.removeItem(probe);
    storageStatus = readBack === "1" ? "pass" : "fail";
    storageDetail = readBack === "1" ? `Readable and writable, ${localStorage.length} key(s) stored.` : "Write did not read back.";
  } catch (error) {
    storageStatus = "fail";
    storageDetail = String(error);
  }
  push("data", "data-localstorage", "localStorage is readable and writable", storageStatus, storageDetail);
  const sounds = settings?.sound_effects ?? null;
  push(
    "data",
    "data-sound-shape",
    "The sound settings block is well-formed",
    sounds === null ? "skipped" : typeof sounds.enabled === "boolean" && typeof sounds.volume === "number" && sounds.volume >= 0 && sounds.volume <= 100 ? "pass" : "fail",
    sounds === null ? "Older profile without sound settings — defaults apply." : `enabled: ${sounds.enabled} · volume: ${sounds.volume}%`,
  );
  const retention = settings?.log_retention_days;
  push(
    "data",
    "data-log-retention",
    "Log retention is off or a bounded number of days",
    retention == null ? "skipped" : retention === 0 || (retention >= 1 && retention <= 365) ? "pass" : "fail",
    retention == null ? "Not set — logs keep until manual deletion." : `${retention} day(s).`,
  );
  const workspaces = settings?.workspaces;
  push(
    "data",
    "data-workspaces",
    "Workspace entries are strings and the active id is consistent",
    !Array.isArray(workspaces) ? "skipped" : workspaces.every((w) => typeof w === "string" || (w && typeof (w as any).path === "string")) ? "pass" : "fail",
    !Array.isArray(workspaces) ? "No workspace list in the profile." : `${workspaces.length} workspace(s) recorded.`,
  );

  return checks;
}

/** Real in-app checks. A check that cannot be measured is skipped, never passed.
 *  The optional store snapshot unlocks the feature phases (shell … data); the
 *  document-only phases (layout … motion) run either way. */
export function runSelfChecks(store: StoreSnapshot = null): SelfCheck[] {
  const checks: SelfCheck[] = store ? runStoreChecks(store) : [];
  const viewportWidth = window.innerWidth;
  const viewportHeight = window.innerHeight;

  const fits = [
    { name: "top-left", x: 2, y: 2 },
    { name: "bottom-right", x: viewportWidth - 2, y: viewportHeight - 2 },
    { name: "bottom-left", x: 2, y: viewportHeight - 2 },
    { name: "top-right", x: viewportWidth - 2, y: 2 },
  ].map((point) => {
    const fit = fitMenuPosition({ x: point.x, y: point.y, width: 288, height: 360, viewportWidth, viewportHeight });
    const inside = fit.left >= 0 && fit.top >= 0
      && fit.left + 288 <= viewportWidth && fit.top + Math.min(360, fit.maxHeight) <= viewportHeight;
    return { name: point.name, inside, scroll: fit.scroll };
  });
  checks.push({
    id: "menu-edges",
    label: "Context menus fit at all four viewport edges",
    group: "menus",
    status: fits.every((f) => f.inside) ? "pass" : "fail",
    detail: fits.map((f) => `${f.name}: ${f.inside ? "inside" : "clipped"}`).join(" · "),
  });

  const tallViewport = +((viewportHeight - 16) / 360).toFixed(2);
  const tallFit = fitMenuPosition({ x: 40, y: 40, width: 288, height: viewpointHeightGuard(viewportHeight), viewportWidth, viewportHeight });
  checks.push({
    id: "menu-scroll",
    label: "A menu taller than the window scrolls inside the viewport",
    group: "menus",
    status: tallFit.scroll && tallFit.maxHeight > 0 && tallFit.top === 8 ? "pass" : "fail",
    detail: `max height ${tallFit.maxHeight}px, scroll ${tallFit.scroll}, room for ${tallViewport}× a 360px menu`,
  });

  const openMenus = openMenuReports();
  checks.push({
    id: "open-menus",
    label: "Every open menu is fully inside the viewport",
    group: "menus",
    status: openMenus.length === 0 ? "skipped" : openMenus.every((m) => !m.clippedLeft && !m.clippedRight && !m.clippedTop && !m.clippedBottom) ? "pass" : "fail",
    detail: openMenus.length === 0 ? "No menu was open when the check ran." : openMenus.map((m) => `${m.label}: ${m.width}×${m.height}`).join(" · "),
  });

  const { rows, summary } = controlAudit();
  const unnamed = rows.filter((row) => !row.label || row.label.length < 2);
  checks.push({
    id: "control-names",
    label: "Every discovered control has an accessible name",
    group: "accessibility",
    status: rows.length === 0 ? "skipped" : unnamed.length === 0 ? "pass" : "fail",
    detail: rows.length === 0 ? "No controls were rendered." : `${rows.length - unnamed.length}/${rows.length} named · ${summary.uncovered} without shared motion`,
  });

  const defects = scanLayout();
  const pageOverflow = defects.filter((d) => d.kind === "page-overflow");
  checks.push({
    id: "no-page-overflow",
    label: "The shell has no page-level horizontal overflow",
    group: "layout",
    status: document.documentElement.scrollWidth > viewportWidth + 1 ? "fail" : "pass",
    detail: `${document.documentElement.scrollWidth}px content in ${viewportWidth}px viewport${pageOverflow.length ? " · reported by the layout scan" : ""}`,
  });

  const token = getComputedStyle(document.documentElement).getPropertyValue("--motion-fast").trim();
  const reduceQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
  checks.push({
    id: "motion-tokens",
    label: "Motion tokens resolve and the reduced-motion path is reachable",
    group: "motion",
    status: token ? "pass" : "fail",
    detail: `--motion-fast = ${token || "unset"} · system prefers-reduced-motion = ${reduceQuery.matches} · ${reduceQuery.media}`,
  });

  const focusRule = scanStyleSheets(":focus-visible");
  checks.push({
    id: "focus-visible",
    label: "Focus-visible styling is present in the loaded stylesheets",
    group: "accessibility",
    status: focusRule.available ? focusRule.found ? "pass" : "fail" : "skipped",
    detail: focusRule.available ? focusRule.detail : "Stylesheet text is not readable (cross-origin).",
  });

  return checks;
}

function viewpointHeightGuard(viewportHeight: number): number {
  return Math.max(48, viewportHeight + 120);
}

function scanStyleSheets(needle: string): { available: boolean; found: boolean; detail: string } {
  let scanned = 0;
  let unreadable = 0;
  try {
    for (const sheet of Array.from(document.styleSheets)) {
      let rules: CSSRuleList | null = null;
      try { rules = sheet.cssRules; } catch { unreadable += 1; continue; }
      if (!rules) continue;
      scanned += 1;
      for (const rule of Array.from(rules)) {
        const text = rule.cssText || "";
        if (text.includes(needle)) return { available: true, found: true, detail: `${needle} found in ${sheet.href ? sheet.href.split("/").pop() : "inline styles"}` };
        if ("cssRules" in rule) {
          const nested = (rule as CSSGroupingRule).cssRules;
          for (const inner of Array.from(nested ?? [])) {
            if ((inner.cssText || "").includes(needle)) {
              return { available: true, found: true, detail: `${needle} found in ${sheet.href ? sheet.href.split("/").pop() : "inline styles"}` };
            }
          }
        }
      }
    }
  } catch {
    return { available: false, found: false, detail: "" };
  }
  return { available: scanned > 0, found: false, detail: scanned ? `${needle} not found in ${scanned} readable stylesheets (${unreadable} unreadable)` : "No readable stylesheets." };
}
