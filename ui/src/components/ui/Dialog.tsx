// Shared modal dialog with a real exit phase.
//
// The shipped settings/diff/confirm dialogs remove themselves on the same frame
// the user closes them. This primitive keeps the surface mounted until the exit
// transition finishes, traps Tab, closes on Escape, and returns focus to the
// element that opened it.
import { useCallback, useEffect, useLayoutEffect, useRef } from "preact/hooks";
import type { ComponentChildren } from "preact";
import { usePresence } from "../../motion";
import { trapTab } from "../../focusTrap";

export interface DialogProps {
  open: boolean;
  title: string;
  onClose: () => void;
  children: ComponentChildren;
  footer?: ComponentChildren;
  class?: string;
  ariaLabel?: string;
  /** Set false for a dialog that must be dismissed only through its actions. */
  closeOnBackdrop?: boolean;
  icon?: ComponentChildren;
}

const FOCUSABLE = 'a[href], button:not(:disabled), input:not(:disabled), textarea:not(:disabled), select:not(:disabled), [tabindex]:not([tabindex="-1"])';

export function Dialog(props: DialogProps) {
  const { open, title, onClose, closeOnBackdrop = true } = props;
  const surface = useRef<HTMLDivElement | null>(null);
  const opener = useRef<HTMLElement | null>(null);
  const { mounted, state } = usePresence(open, 160);

  useEffect(() => {
    if (open) opener.current = document.activeElement as HTMLElement | null;
  }, [open]);

  // `mounted` is the presence state, not the prop: a dialog opened after the
  // component first rendered has no surface ref until presence flips it on.
  // Without it the focus request ran against null and the dialog stayed inert.
  useLayoutEffect(() => {
    if (!open || !mounted) return;
    const frame = typeof requestAnimationFrame === "function"
      ? requestAnimationFrame(() => {
        const root = surface.current;
        if (!root) return;
        const preferred = root.querySelector<HTMLElement>("[data-autofocus]");
        (preferred ?? root.querySelector<HTMLElement>(FOCUSABLE) ?? root).focus();
      })
      : 0;
    return () => { if (frame) cancelAnimationFrame(frame); };
  }, [open, mounted]);

  useEffect(() => {
    if (open) return;
    const target = opener.current;
    opener.current = null;
    if (target && typeof target.focus === "function") queueMicrotask(() => target.focus());
  }, [open]);

  const onKeyDown = useCallback((event: KeyboardEvent) => {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      onClose();
      return;
    }
    trapTab(event, surface.current);
  }, [onClose]);

  if (!mounted) return null;

  return (
    <div
      class="motion-dialog-backdrop"
      data-state={state}
      onClick={() => { if (closeOnBackdrop) onClose(); }}
    >
      <div
        ref={surface}
        class={`motion-dialog${props.class ? ` ${props.class}` : ""}`}
        role="dialog"
        aria-modal="true"
        aria-label={props.ariaLabel ?? title}
        tabIndex={-1}
        onKeyDown={onKeyDown}
        onClick={(event) => event.stopPropagation()}
      >
        <div class="motion-dialog-head">
          {props.icon}
          <h2>{title}</h2>
          <button type="button" class="ghost icon-button" aria-label="Close" onClick={onClose}>×</button>
        </div>
        <div class="motion-dialog-body">{props.children}</div>
        {props.footer ? <div class="motion-dialog-foot">{props.footer}</div> : null}
      </div>
    </div>
  );
}

export default Dialog;
