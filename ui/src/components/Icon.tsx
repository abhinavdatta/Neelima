import type { JSX } from "preact";

export type IconName =
  | "add" | "search" | "spark" | "grid" | "history" | "settings"
  | "close" | "folder" | "more" | "chevron" | "terminal"
  | "minimize" | "maximize" | "restore" | "arrow-up-right"
  | "code" | "layers" | "send" | "move" | "refresh" | "chevron-left"
  | "chevron-right" | "arrow-left" | "clock" | "check" | "alert" | "mail"
  | "compass" | "info" | "file" | "shield" | "activity";

const paths: Record<IconName, JSX.Element> = {
  add: <path d="M12 5v14M5 12h14" />,
  search: <><circle cx="10.8" cy="10.8" r="6.8" /><path d="m16 16 4.5 4.5" /></>,
  spark: <><path d="m12 2 1.9 6.1L20 10l-6.1 1.9L12 18l-1.9-6.1L4 10l6.1-1.9L12 2Z" /><path d="m19 14 .9 2.1L22 17l-2.1.9L19 20l-.9-2.1L16 17l2.1-.9L19 14Z" /></>,
  grid: <><rect x="4" y="4" width="6" height="6" rx="1.4" /><rect x="14" y="4" width="6" height="6" rx="1.4" /><rect x="4" y="14" width="6" height="6" rx="1.4" /><rect x="14" y="14" width="6" height="6" rx="1.4" /></>,
  // Material "history": the counter-clockwise arc is part of the same filled
  // outline as the dial, so it cannot drift into a detached corner bracket at
  // rail size. Drawn on a 32 grid and scaled to the shared 24 viewBox.
  history: (
    <g fill="currentColor" stroke="none" transform="scale(.75)">
      <path d="M20.59 22 15 16.41V7h2v8.58l5 5.01z" />
      <path d="M16 2A13.94 13.94 0 0 0 6 6.23V2H4v8h8V8H7.08A12 12 0 1 1 4 16H2A14 14 0 1 0 16 2" />
    </g>
  ),
  settings: <><circle cx="12" cy="12" r="3" /><path d="m19.4 15 .1.2 1.4 2.4-2.2 2.2-2.6-1.4a7.8 7.8 0 0 1-1.8.8L13.8 22h-3.6l-.5-2.8a7.8 7.8 0 0 1-1.8-.8l-2.6 1.4-2.2-2.2 1.4-2.6a7.8 7.8 0 0 1-.7-1.8L1 12.7V9.3l2.8-.5a7.8 7.8 0 0 1 .8-1.8L3.2 4.4l2.2-2.2L8 3.6a7.8 7.8 0 0 1 1.8-.8L10.2 0h3.6l.5 2.8a7.8 7.8 0 0 1 1.8.8l2.6-1.4 2.2 2.2-1.4 2.6a7.8 7.8 0 0 1 .8 1.8l2.7.5v3.4l-2.8.5a7.8 7.8 0 0 1-.8 1.8Z" transform="translate(1 1) scale(.92)" /></>,
  close: <path d="m6 6 12 12M18 6 6 18" />,
  folder: <path d="M3 6.5A1.5 1.5 0 0 1 4.5 5h5L12 7.5h7.5A1.5 1.5 0 0 1 21 9v8.5a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 17.5v-11Z" />,
  more: <><circle cx="5" cy="12" r="1" /><circle cx="12" cy="12" r="1" /><circle cx="19" cy="12" r="1" /></>,
  chevron: <path d="m7 10 5 5 5-5" />,
  terminal: <><rect x="2.5" y="3" width="19" height="18" rx="3" /><path d="m6 8 3.5 3L6 14m6 0h5" /></>,
  minimize: <path d="M5 12h14" />,
  maximize: <rect x="5" y="5" width="14" height="14" rx="1" />,
  restore: <><path d="M8 8V4h12v12h-4" /><rect x="4" y="8" width="12" height="12" rx="1" /></>,
  "arrow-up-right": <><path d="M7 17 17 7M8 7h9v9" /></>,
  code: <><path d="m8 7-5 5 5 5m8-10 5 5-5 5m-2-12-4 14" /></>,
  layers: <><path d="m12 3 9 5-9 5-9-5 9-5Z" /><path d="m3 12 9 5 9-5M3 16l9 5 9-5" /></>,
  send: <><path d="m3 10 18-7-7 18-3-8-8-3Z" /><path d="m11 13 5-5" /></>,
  move: <><path d="M12 3v18m-3-3 3 3 3-3M9 6l3-3 3 3M3 12h18m-3-3 3 3-3 3M6 9l-3 3 3 3" /></>,
  refresh: <><path d="M20 7v5h-5" /><path d="M19 12a7 7 0 1 1-2-5l3 5" /></>,
  "chevron-left": <path d="m15 18-6-6 6-6" />,
  "chevron-right": <path d="m9 18 6-6-6-6" />,
  "arrow-left": <><path d="M19 12H5" /><path d="m12 19-7-7 7-7" /></>,
  clock: <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>,
  check: <path d="m5 12 4 4L19 6" />,
  alert: <><path d="m12 3 10 18H2L12 3Z" /><path d="M12 9v4m0 3h.01" /></>,
  mail: <><rect x="3" y="5" width="18" height="14" rx="2" /><path d="m3 7 9 6 9-6" /></>,
  compass: <><circle cx="12" cy="12" r="9" /><path d="m15.5 8.5-2 5-5 2 2-5 5-2Z" /></>,
  info: <><circle cx="12" cy="12" r="9" /><path d="M12 11v5.5" /><path d="M12 7.6h.01" /></>,
  file: <><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8l-5-5Z" /><path d="M14 3v5h5" /></>,
  // Safety: the person-with-shield badge on one symmetric 24 grid. The source
  // glyph stacked a filled copy and a 2px stroked copy of the same outline and
  // its shield closed one unit off its own left edge, which read as "broken".
  shield: (
    <>
      <circle cx="9.4" cy="7.4" r="3.9" />
      <path d="M2.8 21.3v-1a5.4 5.4 0 0 1 5.4-5.4h2.8" />
      <path d="M14 13.4a1 1 0 0 1 1-1h5.4a1 1 0 0 1 1 1v5.1c0 2.4-2.9 4-3.7 4.4-.8-.4-3.7-2-3.7-4.4z" />
    </>
  ),
  activity: <><path d="M3 12h4l3-8 4 16 3-8h4" /><path d="M2 4v16m20-16v16" opacity=".5" /></>,
};

export function Icon({ name, size = 20, class: className, ...props }: { name: IconName; size?: number; class?: string } & JSX.SVGAttributes<SVGSVGElement>) {
  return <svg class={className} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false" {...props}>{paths[name]}</svg>;
}
