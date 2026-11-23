// Shared confirm dialog primitive (Phase 3Q-3c). Replaces ad-hoc window.confirm
// calls across the app so destructive actions get a consistent, accessible
// modal instead of a browser alert.
// Adopting it changes no layout or geometry: it renders the existing
// .modal-backdrop / .modal / .modal-head classes plus the shared Button and
// IconButton primitives the app already ships.
// Import from "./ui" (not the deep module) to avoid any import cycle.
//
// Focus contract (3Q-3c): focus enters on Cancel — the safe choice for a
// destructive prompt — Tab cycles inside the dialog, Escape cancels, and focus
// returns to whatever was focused when the dialog opened.
import type { ComponentChildren } from "preact";
import { useCallback, useLayoutEffect, useRef } from "preact/hooks";
import { Button, IconButton } from "./index";
import { trapTab } from "../../focusTrap";

export interface ConfirmDialogProps {
  /** Visible only while `open` is true. */
  open: boolean;
  /** Dialog title (rendered in the modal head). */
  title: string;
  /** Body message. Plain text or preact nodes. */
  message: string | ComponentChildren;
  /** Called when the user confirms. Returning false prevents close. */
  onConfirm: () => void | boolean;
  /** Called when the user cancels or dismisses. */
  onCancel: () => void;
  /** Label for the confirm button. Defaults to "Confirm". */
  confirmLabel?: string;
  /** Label for the cancel button. Defaults to "Cancel". */
  cancelLabel?: string;
  /** When true, the confirm button uses the danger (primary/destructive) styling. */
  danger?: boolean;
}

export function ConfirmDialog(props: ConfirmDialogProps) {
  const {
    open, title, message, onConfirm, onCancel,
    confirmLabel = "Confirm", cancelLabel = "Cancel", danger = false,
  } = props;
  const modal = useRef<HTMLDivElement | null>(null);
  const returnFocus = useRef<HTMLElement | null>(null);

  const handleConfirm = useCallback(() => {
    const result = onConfirm();
    if (result !== false) onCancel();
  }, [onConfirm, onCancel]);

  const handleCancel = useCallback(() => { onCancel(); }, [onCancel]);

  // Layout effect: focus must be inside the dialog on the frame it appears.
  useLayoutEffect(() => {
    if (!open) return;
    returnFocus.current = document.activeElement as HTMLElement | null;
    modal.current?.querySelector<HTMLElement>(".confirm-actions .btn-no")?.focus();
    return () => {
      const target = returnFocus.current;
      returnFocus.current = null;
      queueMicrotask(() => target?.focus?.());
    };
  }, [open]);

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === "Escape") {
      // Stop here: an enclosing dialog must not close underneath this one.
      event.preventDefault();
      event.stopPropagation();
      handleCancel();
      return;
    }
    // The same trap every other dialog uses (3Q-4).
    trapTab(event, modal.current);
  };

  if (!open) return null;

  return (
    <div class="modal-backdrop" onClick={(event) => { event.stopPropagation(); handleCancel(); }}>
      <div
        class="modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="confirm-title"
        aria-describedby={typeof message === "string" ? "confirm-message" : undefined}
        ref={modal}
        onKeyDown={onKeyDown}
        onClick={(e) => e.stopPropagation()}
      >
        <div class="modal-head">
          <h2 id="confirm-title">{title}</h2>
          <IconButton icon="close" label="Close" onClick={handleCancel} />
        </div>
        <div class="confirm-body" role="document">
          {typeof message === "string" ? <p id="confirm-message">{message}</p> : message}
        </div>
        <div class="confirm-actions">
          <Button variant="secondary" onClick={handleCancel}>{cancelLabel}</Button>
          <Button variant={danger ? "danger" : "primary"} onClick={handleConfirm}>
            {confirmLabel}
          </Button>
        </div>
      </div>
    </div>
  );
}

export default ConfirmDialog;
