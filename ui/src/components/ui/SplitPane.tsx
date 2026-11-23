// Resizable splitter: the Files explorer/editor boundary and the terminal dock.
//
// `orientation` describes the SEPARATOR's visual orientation, matching ARIA:
// "vertical" is the side-by-side explorer split (edit with Left/Right) and
// "horizontal" is the terminal's top edge (edit with Up/Down). The default is
// the original explorer behaviour, byte-identical for its consumer.
//
// All math lives in splitPane.ts / terminalDock.ts; this component only renders
// and routes input. Accessibility: the handle is a real `role="separator"` with
// a name, value and bounds, focusable and operable with the arrow keys
// (Home/End jump to the limits). Double-click resets to the default size.
import { useRef } from "preact/hooks";
import { splitWidthForKey, splitWidthForDrag } from "../../splitPane";
import type { SplitBounds } from "../../splitPane";
import { terminalHeightForKey, terminalHeightForDrag } from "../../terminalDock";

export interface SplitPaneProps {
  /** Current size along the resize axis (width or height). */
  width: number;
  bounds: SplitBounds;
  /** Live size while dragging/resizing. */
  onWidth: (width: number) => void;
  /** Called once per gesture so the size is persisted, not streamed. */
  onCommit?: (width: number) => void;
  /** Double-click target. */
  defaultWidth: number;
  label: string;
  /** "vertical" (default, explorer) or "horizontal" (terminal top edge). */
  orientation?: "vertical" | "horizontal";
  /** Root class; defaults to the explorer's `fw-split`. */
  class?: string;
}

export function SplitPane(props: SplitPaneProps) {
  const horizontal = props.orientation === "horizontal";
  const drag = useRef<{ startSize: number; startX: number; startY: number; last: number } | null>(null);

  const finish = () => {
    const current = drag.current;
    drag.current = null;
    if (current) props.onCommit?.(current.last);
    window.removeEventListener("pointermove", onMove);
    window.removeEventListener("pointerup", finish);
    window.removeEventListener("pointercancel", finish);
  };

  const onMove = (event: PointerEvent) => {
    const current = drag.current;
    if (!current) return;
    current.last = horizontal
      ? terminalHeightForDrag(current.startSize, current.startY, event.clientY, props.bounds)
      : splitWidthForDrag(current.startSize, current.startX, event.clientX, props.bounds);
    props.onWidth(current.last);
  };

  const onPointerDown = (event: PointerEvent) => {
    if (event.button !== 0) return;
    event.preventDefault();
    drag.current = {
      startSize: props.width,
      startX: event.clientX,
      startY: event.clientY,
      last: props.width,
    };
    (event.currentTarget as HTMLElement).setPointerCapture?.(event.pointerId);
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", finish);
    window.addEventListener("pointercancel", finish);
  };

  const onKeyDown = (event: KeyboardEvent) => {
    const next = horizontal
      ? terminalHeightForKey(event.key, props.width, props.bounds)
      : splitWidthForKey(event.key, props.width, props.bounds);
    if (next === null) return;
    event.preventDefault();
    props.onWidth(next);
    props.onCommit?.(next);
  };

  return (
    <div
      class={props.class ?? "fw-split"}
      role="separator"
      aria-orientation={horizontal ? "horizontal" : "vertical"}
      aria-label={props.label}
      aria-valuenow={Math.round(props.width)}
      aria-valuemin={props.bounds.min}
      aria-valuemax={props.bounds.max}
      tabIndex={0}
      title="Drag to resize · double-click to reset"
      onPointerDown={onPointerDown}
      onKeyDown={onKeyDown}
      onDblClick={() => {
        props.onWidth(props.defaultWidth);
        props.onCommit?.(props.defaultWidth);
      }}
    />
  );
}

export default SplitPane;
