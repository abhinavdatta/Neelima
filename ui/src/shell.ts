// Phase 3Q-3a — shell/navigation arithmetic and truthful titlebar context.
//
// The rail dock breakpoint is derived, not chosen: a docked panel may only take
// space when the file workspace can still honour the explorer/editor minimums.
// Keep the geometry here so the responsive rule is unit-tested once.

import { EDITOR_MIN_WIDTH, SPLIT_MIN_WIDTH } from "./splitPane";
import type { View } from "./store";

export type RailPanel = "history" | "tools";
export type RailPresentation = "dock" | "overlay";

export const RAIL_WIDTH = 72;
export const DOCK_PANEL_WIDTH = 280;
/** Mirrors --app-inset in styles.css. */
export const APP_INSET = 12;
/** Mirrors --panel-gutter in styles.css. */
export const PANEL_GUTTER = 24;
/** Width of the explorer/editor separator in styles.css. */
export const WORKSPACE_SPLITTER_WIDTH = 4;

/** Explorer + splitter + editor: the narrowest honest Files workspace. */
export const MIN_WORKSPACE_WIDTH =
  SPLIT_MIN_WIDTH + WORKSPACE_SPLITTER_WIDTH + EDITOR_MIN_WIDTH;

/** Window width required to dock the panel without shrinking the workspace. */
export const DOCK_BREAKPOINT =
  RAIL_WIDTH + 2 * APP_INSET + 2 * PANEL_GUTTER + MIN_WORKSPACE_WIDTH + DOCK_PANEL_WIDTH;

/** Total width of the rail plus its docked panel. */
export const RAIL_DOCK_WIDTH = RAIL_WIDTH + DOCK_PANEL_WIDTH;

/** Unknown or non-finite widths must take the safe overlay path. */
export function railPresentation(windowWidth: number): RailPresentation {
  return Number.isFinite(windowWidth) && windowWidth >= DOCK_BREAKPOINT ? "dock" : "overlay";
}

export function workspaceName(path: string | null | undefined): string | null {
  const trimmed = String(path ?? "").trim().replace(/[\\/]+$/, "");
  if (!trimmed) return null;
  return trimmed.split(/[\\/]/).pop() || null;
}

export function viewLabel(view: string): string {
  return ({
    provider: "Provider sign-in",
    automations: "Automations",
    marketplace: "Marketplace",
    search: "Search your task history",
    tasks: "Tasks · execution history",
    // v2.6.0: the checkpoints view is gone — checkpoints live inside each chat.
    "task-manager": "Task Manager",
    "console-logs": "Console Logs",
    task: "Past task · read only",
    files: "Project files",
    // AIQ-5 / AIQ-6
    usage: "Usage & billing",
    quality: "Quality Center",
    // Task B: the guided walkthrough catalogue.
    learn: "Learning Centre",
  } as Record<string, string>)[view] ?? "Neelima";
}

export interface TitlebarContextInput {
  view: View;
  workspaceName: string | null;
  openTaskTitle: string | null;
}

/**
 * The center label names the thing the user is actually looking at. An opened
 * task is continuable in this build, so its chat view deliberately has no
 * "read only" suffix; the suffix belongs only to a real task view.
 */
export function titlebarContext(input: TitlebarContextInput): string {
  const task = input.openTaskTitle?.trim();
  if (input.view === "task") return task ? `${task} · read only` : "Past task · read only";
  if (input.view === "chat") return task || input.workspaceName?.trim() || "Choose a project to begin";
  return viewLabel(input.view) || input.workspaceName?.trim() || "Neelima";
}

export function railPanelTitle(panel: RailPanel): string {
  return panel === "history" ? "Projects & recent tasks" : "Workspace tools";
}
