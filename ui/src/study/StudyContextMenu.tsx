import { createContext } from "preact";
import type { ComponentChildren } from "preact";
import { useContext, useEffect, useMemo, useRef, useState } from "preact/hooks";
import { ContextMenu } from "../components/ContextMenu";
import type { ContextMenuItem } from "../components/ContextMenu";
import { ConfirmDialog } from "../components/ui/ConfirmDialog";
import { Dialog } from "../components/ui/Dialog";
import { Icon } from "../components/Icon";
import type { IconName } from "../components/Icon";
import { MAX_CARD_BACK, MAX_CARD_FRONT } from "./studyData";
import type { StudyCard, StudyCardKind } from "./studyData";

export interface StudyMenuAction {
  id: string;
  label: string;
  icon?: IconName;
  disabled?: boolean;
  disabledReason?: string;
  danger?: boolean;
  separatorBefore?: boolean;
  children?: StudyMenuAction[];
  onSelect?: () => void | Promise<unknown>;
}

export interface StudyMenuRequest {
  /** Stable id for the item whose menu is open. */
  key: string;
  /** Trigger element, or a viewport point for right-click menus. */
  anchor: HTMLElement | { x: number; y: number };
  title: string;
  actions: StudyMenuAction[];
  /** Element that regains focus when the menu closes. */
  returnFocus?: HTMLElement | null;
}

export interface StudyConfirmRequest {
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  onConfirm: () => void | Promise<unknown>;
}

export interface StudyPromptRequest {
  title: string;
  label: string;
  initialValue: string;
  maxLength?: number;
  confirmLabel?: string;
  onConfirm: (value: string) => void | Promise<unknown>;
}

export interface StudyDetailsRequest {
  title: string;
  rows: { label: string; value: string }[];
}

export interface StudyCardEditRequest {
  card: StudyCard;
  onSave: (input: { front: string; back: string; kind: StudyCardKind }) => void | Promise<unknown>;
}

export interface StudyMenuApi {
  openMenu: (request: StudyMenuRequest) => void;
  closeMenu: () => void;
  isOpen: (key: string) => boolean;
  confirm: (request: StudyConfirmRequest) => void;
  prompt: (request: StudyPromptRequest) => void;
  details: (request: StudyDetailsRequest) => void;
  editCard: (request: StudyCardEditRequest) => void;
}

const noop = () => undefined;
const FALLBACK_API: StudyMenuApi = {
  openMenu: noop,
  closeMenu: noop,
  isOpen: () => false,
  confirm: noop,
  prompt: noop,
  details: noop,
  editCard: noop,
};

const StudyMenuContext = createContext<StudyMenuApi | null>(null);

export function useStudyMenu(): StudyMenuApi {
  return useContext(StudyMenuContext) ?? FALLBACK_API;
}

type MenuState = StudyMenuRequest & {
  token: number;
  x: number;
  y: number;
  presentation: "popover" | "sheet";
};

function anchorPoint(anchor: HTMLElement | { x: number; y: number }) {
  if (typeof HTMLElement !== "undefined" && anchor instanceof HTMLElement) {
    const rect = anchor.getBoundingClientRect();
    return { x: rect.left, y: rect.bottom + 4, rect };
  }
  return { x: (anchor as { x: number; y: number }).x, y: (anchor as { x: number; y: number }).y, rect: null };
}

function useMenuPresentation(mobile: boolean, anchor: HTMLElement | { x: number; y: number }) {
  if (!mobile) return "popover" as const;
  const width = typeof window === "undefined" ? 390 : window.innerWidth;
  if (width < 640) return "sheet" as const;
  // On a wider touch screen, keep a compact anchored menu when it has room on
  // both sides; otherwise use the bottom sheet for an easy-to-reach target.
  if (typeof HTMLElement !== "undefined" && anchor instanceof HTMLElement) {
    const rect = anchor.getBoundingClientRect();
    if (rect.left >= 140 && width - rect.right >= 140) return "popover" as const;
  }
  return "sheet" as const;
}

function StudyPromptDialog({
  request,
  onClose,
  onError,
}: {
  request: StudyPromptRequest;
  onClose: () => void;
  onError: (error: unknown) => void;
}) {
  const [value, setValue] = useState(request.initialValue);
  const save = () => {
    const text = value.trim();
    if (!text) return;
    onClose();
    void Promise.resolve()
      .then(() => request.onConfirm(text))
      .catch(onError);
  };
  const inputId = "study-prompt-input";
  return (
    <Dialog
      open
      title={request.title}
      onClose={onClose}
      footer={
        <>
          <button type="button" class="ghost" onClick={onClose}>Cancel</button>
          <button type="button" class="study-primary" disabled={!value.trim()} onClick={save}>
            {request.confirmLabel ?? "Save"}
          </button>
        </>
      }
    >
      <label class="study-field" for={inputId}>
        <span>{request.label}</span>
        <input
          id={inputId}
          value={value}
          maxLength={request.maxLength}
          autofocus
          onInput={(event: any) => setValue(event.currentTarget.value)}
          onKeyDown={(event: any) => {
            if (event.key === "Enter") {
              event.preventDefault();
              save();
            }
          }}
        />
      </label>
    </Dialog>
  );
}

function StudyDetailsDialog({ request, onClose }: { request: StudyDetailsRequest; onClose: () => void }) {
  return (
    <Dialog
      open
      title={request.title}
      onClose={onClose}
      footer={<button type="button" class="study-primary" onClick={onClose}>Close</button>}
    >
      <dl class="study-details">
        {request.rows.map((row) => (
          <div key={row.label} style="display: contents">
            <dt>{row.label}</dt>
            <dd>{row.value}</dd>
          </div>
        ))}
      </dl>
    </Dialog>
  );
}

function StudyCardEditDialog({
  request,
  onClose,
  onError,
}: {
  request: StudyCardEditRequest;
  onClose: () => void;
  onError: (error: unknown) => void;
}) {
  const [front, setFront] = useState(request.card.front);
  const [back, setBack] = useState(request.card.back);
  const [kind, setKind] = useState<StudyCardKind>(request.card.kind);
  const save = () => {
    if (!front.trim() || !back.trim()) return;
    onClose();
    void Promise.resolve()
      .then(() => request.onSave({ front, back, kind }))
      .catch(onError);
  };
  return (
    <Dialog
      open
      title="Edit card"
      onClose={onClose}
      footer={
        <>
          <button type="button" class="ghost" onClick={onClose}>Cancel</button>
          <button
            type="button"
            class="study-primary"
            disabled={!front.trim() || !back.trim()}
            onClick={save}
          >
            Save changes
          </button>
        </>
      }
    >
      <div class="study-paste-fields">
        <label class="study-field">
          <span>Prompt or question</span>
          <input
            value={front}
            maxLength={MAX_CARD_FRONT}
            autofocus
            onInput={(event: any) => setFront(event.currentTarget.value)}
          />
        </label>
        <label class="study-field">
          <span>Answer</span>
          <textarea
            rows={4}
            value={back}
            maxLength={MAX_CARD_BACK}
            onInput={(event: any) => setBack(event.currentTarget.value)}
          />
        </label>
        <label class="study-field">
          <span>Card type</span>
          <select value={kind} onChange={(event: any) => setKind(event.currentTarget.value as StudyCardKind)}>
            <option value="card">Flashcard (show the answer)</option>
            <option value="question">Question (type an answer first)</option>
          </select>
        </label>
        <p class="dim">Saving edits keeps the card's review stage and due date.</p>
      </div>
    </Dialog>
  );
}

export function StudyMenuProvider({
  mobile = false,
  onNotice,
  children,
}: {
  mobile?: boolean;
  onNotice?: (text: string, tone?: "ok" | "warn") => void;
  children: ComponentChildren;
}) {
  const [menu, setMenu] = useState<MenuState | null>(null);
  const [confirmRequest, setConfirmRequest] = useState<StudyConfirmRequest | null>(null);
  const [promptRequest, setPromptRequest] = useState<StudyPromptRequest | null>(null);
  const [detailsRequest, setDetailsRequest] = useState<StudyDetailsRequest | null>(null);
  const [cardEditRequest, setCardEditRequest] = useState<StudyCardEditRequest | null>(null);
  const tokenRef = useRef(0);
  const executedRef = useRef<number | null>(null);
  const menuRef = useRef<MenuState | null>(null);
  menuRef.current = menu;

  const reportError = (error: unknown) => {
    const text = error instanceof Error ? error.message : String(error);
    onNotice?.(text || "The action could not be completed.", "warn");
  };

  const api = useMemo<StudyMenuApi>(() => ({
    openMenu: (request) => {
      const point = anchorPoint(request.anchor);
      const presentation = useMenuPresentation(mobile, request.anchor);
      tokenRef.current += 1;
      executedRef.current = null;
      setMenu({
        ...request,
        returnFocus: request.returnFocus ?? (typeof HTMLElement !== "undefined" && request.anchor instanceof HTMLElement ? request.anchor : null),
        token: tokenRef.current,
        x: point.x,
        y: point.y,
        presentation,
      });
    },
    closeMenu: () => setMenu(null),
    isOpen: (key) => menu?.key === key,
    confirm: (request) => setConfirmRequest(request),
    prompt: (request) => setPromptRequest(request),
    details: (request) => setDetailsRequest(request),
    editCard: (request) => setCardEditRequest(request),
  }), [mobile, menu, onNotice]);

  // Keep an anchored menu tied to its trigger when the window or a scroll
  // container moves. A detached item closes its menu.
  useEffect(() => {
    if (!menu) return;
    const anchor = menu.anchor;
    const reposition = () => {
      if (typeof HTMLElement !== "undefined" && anchor instanceof HTMLElement) {
        if (!anchor.isConnected) {
          setMenu(null);
          return;
        }
        const point = anchorPoint(anchor);
        setMenu((current) => {
          if (!current || current.token !== menu.token) return current;
          if (current.x === point.x && current.y === point.y) return current;
          return { ...current, x: point.x, y: point.y };
        });
      }
    };
    window.addEventListener("resize", reposition);
    window.addEventListener("scroll", reposition, true);
    // If the item is removed while its menu is open, close the menu instead of
    // leaving an orphaned surface anchored to a detached element.
    let observer: MutationObserver | null = null;
    let watcher = 0;
    if (typeof HTMLElement !== "undefined" && anchor instanceof HTMLElement) {
      if (typeof MutationObserver !== "undefined" && typeof document !== "undefined" && document.body) {
        observer = new MutationObserver(() => {
          if (!anchor.isConnected) setMenu(null);
        });
        observer.observe(document.body, { childList: true, subtree: true });
      }
      // Fallback for environments where mutation delivery is delayed.
      watcher = window.setInterval(() => {
        if (!anchor.isConnected) setMenu(null);
      }, 100);
    }
    return () => {
      window.removeEventListener("resize", reposition);
      window.removeEventListener("scroll", reposition, true);
      observer?.disconnect();
      if (watcher) window.clearInterval(watcher);
    };
  }, [menu]);

  const dismissMenu = () => {
    const focusTarget = menuRef.current?.returnFocus;
    setMenu(null);
    if (focusTarget) queueMicrotask(() => focusTarget.focus?.());
  };

  const items: ContextMenuItem[] = menu
    ? menu.actions.map((action) => ({
        id: action.id,
        label: action.label,
        icon: action.icon ? <Icon name={action.icon} size={15} /> : undefined,
        disabled: action.disabled,
        disabledReason: action.disabledReason,
        destructive: action.danger,
        separatorBefore: action.separatorBefore,
        children: action.children?.map((child) => ({
          id: child.id,
          label: child.label,
          icon: child.icon ? <Icon name={child.icon} size={15} /> : undefined,
          disabled: child.disabled,
          disabledReason: child.disabledReason,
          destructive: child.danger,
          separatorBefore: child.separatorBefore,
          onSelect: child.onSelect
            ? () => {
                const token = menu.token;
                if (executedRef.current === token) return;
                executedRef.current = token;
                setMenu(null);
                menu.returnFocus?.focus?.();
                try {
                  const result = child.onSelect?.();
                  if (result && typeof (result as Promise<unknown>).then === "function") {
                    void (result as Promise<unknown>).catch(reportError);
                  }
                } catch (error) {
                  reportError(error);
                }
              }
            : undefined,
        })),
        onSelect: action.onSelect
          ? () => {
              const token = menu.token;
              if (executedRef.current === token) return;
              executedRef.current = token;
              setMenu(null);
              const focusTarget = menu.returnFocus;
              focusTarget?.focus?.();
              try {
                const result = action.onSelect?.();
                if (result && typeof (result as Promise<unknown>).then === "function") {
                  void (result as Promise<unknown>).catch(reportError);
                }
              } catch (error) {
                reportError(error);
              }
            }
          : undefined,
      }))
    : [];

  return (
    <StudyMenuContext.Provider value={api}>
      {children}
      {menu ? (
        <ContextMenu
          key={menu.token}
          x={menu.x}
          y={menu.y}
          label={menu.title}
          title={menu.title}
          presentation={menu.presentation}
          class="study-context-menu"
          items={items}
          returnFocus={() => menu.returnFocus ?? null}
          onClose={dismissMenu}
        />
      ) : null}
      <ConfirmDialog
        open={confirmRequest !== null}
        title={confirmRequest?.title ?? ""}
        message={confirmRequest?.message ?? ""}
        confirmLabel={confirmRequest?.confirmLabel}
        cancelLabel={confirmRequest?.cancelLabel}
        danger
        onConfirm={() => {
          const request = confirmRequest;
          if (!request) return false;
          void Promise.resolve()
            .then(() => request.onConfirm())
            .catch(reportError);
          return true;
        }}
        onCancel={() => setConfirmRequest(null)}
      />
      {promptRequest ? (
        <StudyPromptDialog
          key={`${promptRequest.title}-${promptRequest.initialValue}`}
          request={promptRequest}
          onClose={() => setPromptRequest(null)}
          onError={reportError}
        />
      ) : null}
      {detailsRequest ? (
        <StudyDetailsDialog request={detailsRequest} onClose={() => setDetailsRequest(null)} />
      ) : null}
      {cardEditRequest ? (
        <StudyCardEditDialog
          key={cardEditRequest.card.id}
          request={cardEditRequest}
          onClose={() => setCardEditRequest(null)}
          onError={reportError}
        />
      ) : null}
    </StudyMenuContext.Provider>
  );
}

/** Dedicated left-click menu trigger for a Study item. The click never runs
 * the item's primary action. Right-click and the Context Menu key also open
 * the same action list. */
export function StudyMenuTrigger({
  menuKey,
  label,
  getRequest,
  class: className,
}: {
  menuKey: string;
  label: string;
  getRequest: () => Omit<StudyMenuRequest, "key" | "anchor" | "returnFocus"> | null;
  class?: string;
}) {
  const menu = useStudyMenu();
  const buttonRef = useRef<HTMLButtonElement | null>(null);
  const open = menu.isOpen(menuKey);
  const show = (anchor: HTMLElement | { x: number; y: number }, event: Event) => {
    event.preventDefault();
    event.stopPropagation();
    if (open) {
      menu.closeMenu();
      return;
    }
    const request = getRequest();
    if (!request) return;
    menu.openMenu({
      ...request,
      key: menuKey,
      anchor,
      returnFocus: buttonRef.current,
    });
  };
  return (
    <button
      ref={buttonRef}
      type="button"
      class={`study-menu-trigger${open ? " is-open" : ""}${className ? ` ${className}` : ""}`}
      aria-label={`More actions for ${label}`}
      aria-haspopup="menu"
      aria-expanded={open}
      title="More actions"
      onClick={(event: any) => show(buttonRef.current ?? { x: 0, y: 0 }, event)}
      onContextMenu={(event: any) => show(buttonRef.current ?? { x: 0, y: 0 }, event)}
      onPointerDown={(event: any) => event.stopPropagation()}
    >
      <Icon name="more" size={16} />
    </button>
  );
}
