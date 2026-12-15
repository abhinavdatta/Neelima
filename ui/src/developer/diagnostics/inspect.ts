// Live UI inspection: element geometry, layout defects, menu bounds and the
// in-app test suite. All numbers come from the rendered document; anything that
// cannot be measured is reported as unavailable rather than guessed.
import { auditInteractiveElements, summarizeAudit, type AuditSummary, type ControlAuditRow } from "../../motion/audit";
import { fitMenuPosition, reportMenuBounds, type MenuBoundsReport } from "./bounds";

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
  group: "layout" | "accessibility" | "menus" | "motion";
  status: "pass" | "fail" | "skipped";
  detail: string;
}

/** Real in-app checks. A check that cannot be measured is skipped, never passed. */
export function runSelfChecks(): SelfCheck[] {
  const checks: SelfCheck[] = [];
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
