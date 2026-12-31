import type { JSX, SVGAttributes } from "preact";

export type IconName =
  | "add" | "search" | "spark" | "grid" | "history" | "settings"
  | "close" | "folder" | "more" | "chevron" | "terminal"
  | "minimize" | "maximize" | "restore" | "arrow-up-right"
  | "code" | "layers" | "send" | "move" | "refresh" | "chevron-left"
  | "chevron-right" | "arrow-left" | "clock" | "check" | "alert" | "mail"
  | "compass" | "info" | "file" | "shield" | "activity"
  | "undo" | "redo" | "wrap" | "save" | "edit" | "copy"
  | "menu" | "lock" | "play"
  | "files" | "git-branch" | "blocks" | "panel-left-close" | "panel-left-open"
  | "pin" | "pin-off" | "chat" | "keyboard"
  | "image" | "camera" | "scissors" | "pen" | "circle" | "rectangle"
  | "eraser" | "highlighter" | "text" | "arrow" | "save" | "copy"
  | "chevron-up" | "chevron-down" | "paperclip" | "minus" | "download"
  | "cpu" | "drive" | "list" | "globe" | "pause" | "book";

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
  undo: <><path d="M9 7 4 12l5 5" /><path d="M4 12h8a6 6 0 0 1 6 6v1" /></>,
  redo: <><path d="m15 7 5 5-5 5" /><path d="M20 12h-8a6 6 0 0 0-6 6v1" /></>,
  wrap: <><path d="M4 6h16M4 12h12a3 3 0 1 1 0 6h-2" /><path d="m16 16-2 2 2 2M4 18h6" /></>,
  save: <><path d="M5 4h12l2 2v14H5z" /><path d="M8 4v6h8V4M8 20v-6h8v6" /></>,
  edit: <><path d="M4 20h4L20 8l-4-4L4 16v4Z" /><path d="m14 6 4 4" /></>,
  copy: <><rect x="8" y="8" width="12" height="12" rx="2" /><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2" /></>,
  pen: <><path d="M4 20h4l12-12-4-4L4 16v4Z" /><path d="M10 6 14 10" stroke-linecap="round" /></>,
  menu: <><rect x="3" y="4" width="18" height="16" rx="2.5" /><path d="M3 9h18M8 9v11" /></>,
  lock: <><rect x="4" y="10" width="16" height="11" rx="2" /><path d="M8 10V7a4 4 0 0 1 8 0v3M12 14v3" /></>,
  play: <path d="m8 5 11 7-11 7V5Z" />,
  // Activity-bar set. Lucide geometry on the shared 24 grid so the rails keep
  // one stroke weight and one optical size across every surface.
  files: <><path d="M20 7h-3a2 2 0 0 1-2-2V2" /><path d="M9 18a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h7l4 4v10a2 2 0 0 1-2 2Z" /><path d="M3 7.6v12.8A1.6 1.6 0 0 0 4.6 22h9.8" /></>,
  "git-branch": <><path d="M6 3v12" /><circle cx="18" cy="6" r="3" /><circle cx="6" cy="18" r="3" /><path d="M18 9a9 9 0 0 1-9 9" /></>,
  blocks: <><rect width="7" height="7" x="14" y="3" rx="1" /><path d="M10 21V8a1 1 0 0 0-1-1H4a1 1 0 0 0-1 1v12a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-5a1 1 0 0 0-1-1H3" /></>,
  "panel-left-close": <><rect width="18" height="18" x="3" y="3" rx="2" /><path d="M9 3v18" /><path d="m16 15-3-3 3-3" /></>,
  "panel-left-open": <><rect width="18" height="18" x="3" y="3" rx="2" /><path d="M9 3v18" /><path d="m14 9 3 3-3 3" /></>,
  pin: <><path d="M12 17v5" /><path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z" /></>,
  "pin-off": <><path d="M12 17v5" /><path d="M15 9.34V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H7.89" /><path d="m2 2 20 20" /><path d="M9 9v1.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h11" /></>,
  chat: <path d="M7.9 20A9 9 0 1 0 4 16.1L2 22Z" />,
  keyboard: <><rect x="3" y="4" width="18" height="16" rx="2" ry="2" /><rect x="5" y="6" width="2" height="2" rx="0.5" /><rect x="9" y="6" width="2" height="2" rx="0.5" /><rect x="13" y="6" width="2" height="2" rx="0.5" /><rect x="17" y="6" width="2" height="2" rx="0.5" /><rect x="5" y="10" width="2" height="2" rx="0.5" /><rect x="9" y="10" width="2" height="2" rx="0.5" /><rect x="13" y="10" width="2" height="2" rx="0.5" /><rect x="17" y="10" width="2" height="2" rx="0.5" /></>,
  image: <><rect x="3" y="3" width="18" height="18" rx="2" ry="2" /><circle cx="8.5" cy="8.5" r="1.5" /><path d="m21 15-3-3L5 19l5-5 3 3-2 2z" /></>,
  camera: <><rect x="4" y="3" width="16" height="10" rx="1" ry="1" /><circle cx="12" cy="9" r="2" /><path d="M9 12h6l1 6H8z" /></>,
  scissors: <><circle cx="6" cy="6" r="1" /><circle cx="6" cy="18" r="1" /><path d="m14.5 4.5-1 1L11 9l2.5 2.5L16 11l1-1-3-3z" /><path d="m9 15 1 1-3 3-1-1z" /></>,
  circle: <><circle cx="12" cy="12" r="8" /></>,
  rectangle: <><rect x="3" y="3" width="18" height="18" rx="1" ry="1" /></>,
  eraser: <><path d="M12 14l5-5 3 3-5 5z" /><path d="M18 7l2 2-5 5-2-2z" /></>,
  highlighter: <><path d="M3 7h16M3 13h16M3 19h8" stroke-linecap="round" /></>,
  text: <><path d="M6 6h12v2H6zM4 20h16v2H4z" /></>,
  arrow: <><path d="M4 12h16" /><path d="m16 9 4 3-4 3" /></>,
  "chevron-up": <path d="m6 15 6-6 6 6" />,
  "chevron-down": <path d="m6 9 6 6 6-6" />,
  paperclip: <path d="m21.4 11.05-9.19 9.19a6 6 0 0 1-8.49-8.49l8.57-8.57A4 4 0 1 1 18 8.84l-8.59 8.57a2 2 0 0 1-2.83-2.83l8.49-8.48" />,
  minus: <path d="M5 12h14" />,
  download: <><path d="M12 3v12" /><path d="m6 10 6 6 6-6" /><path d="M4 21h16" /></>,
  // Task Manager remake (v4.8.0): monitor, storage, list and globe glyphs on
  // the shared 24 grid / 1.7 stroke so the section tabs keep one optical size.
  cpu: <><rect x="7" y="7" width="10" height="10" rx="1.5" /><rect x="10.2" y="10.2" width="3.6" height="3.6" rx="0.6" /><path d="M12 3v2.4M12 18.6V21M3 12h2.4M18.6 12H21M6 6l1.7 1.7M18 6l-1.7 1.7M6 18l1.7-1.7M18 18l-1.7-1.7" /></>,
  drive: <><rect x="3" y="5" width="18" height="14" rx="2" /><path d="M3 12h18" /><path d="M7 15.5h.01M10.5 15.5h.01" /></>,
  list: <><path d="M9 6h11M9 12h11M9 18h11" /><path d="M4.5 6h.01M4.5 12h.01M4.5 18h.01" /></>,
  globe: <><circle cx="12" cy="12" r="9" /><path d="M3 12h18" /><path d="M12 3c2.4 2.4 3.7 5.4 3.7 9s-1.3 6.6-3.7 9c-2.4-2.4-3.7-5.4-3.7-9S9.6 5.4 12 3Z" /></>,
  pause: <><rect x="6.5" y="5" width="3.6" height="14" rx="1" /><rect x="13.9" y="5" width="3.6" height="14" rx="1" /></>,
  book: <><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" /><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z" /></>,
};

export function Icon({ name, size = 20, class: className, ...props }: { name: IconName; size?: number; class?: string } & SVGAttributes<SVGSVGElement>) {
  return <svg class={className} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false" {...props}>{paths[name]}</svg>;
}
