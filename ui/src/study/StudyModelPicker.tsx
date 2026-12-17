// Study model picker: a themed listbox built from buttons instead of a native
// <select>. The browser/OS paints a native select popup with its own grey
// surface, which cannot follow Neelima's theme; this popup uses the same
// Verde tokens as the rest of the app.
import { useEffect, useRef, useState } from "preact/hooks";
import { Icon } from "../components/Icon";
import type { StudyProviderOption } from "./studyChat";

interface Props {
  providers: StudyProviderOption[];
  value: string;
  disabled?: boolean;
  onRefresh: () => void;
  onChange: (id: string) => void;
  /** Extra class on the wrapper, e.g. "study-m-model" for the mobile layout. */
  class?: string;
}

export function StudyModelPicker({ providers, value, disabled, onRefresh, onChange, class: extra = "" }: Props) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);

  const selected = providers.find((option) => option.id === value) ?? null;
  const text = selected ? `${selected.label} · ${selected.model}` : "No model set up";

  const openList = () => {
    if (disabled) return;
    onRefresh();
    setOpen(true);
  };

  const closeList = (returnFocus = false) => {
    setOpen(false);
    if (returnFocus) triggerRef.current?.focus();
  };

  const choose = (id: string) => {
    onChange(id);
    setOpen(false);
    triggerRef.current?.focus();
  };

  useEffect(() => {
    if (!open) return;
    const current = listRef.current?.querySelector<HTMLElement>(".study-model-option.selected")
      ?? listRef.current?.querySelector<HTMLElement>(".study-model-option");
    current?.focus();
    const onPointerDown = (event: Event) => {
      const target = event.target as Node | null;
      if (target && !rootRef.current?.contains(target)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      closeList(true);
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const onListKeyDown = (event: KeyboardEvent) => {
    const options = Array.from(listRef.current?.querySelectorAll<HTMLElement>(".study-model-option") ?? []);
    const index = options.indexOf(event.currentTarget === event.target ? event.target as HTMLElement : (document.activeElement as HTMLElement));
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (!options.length) return;
      const at = index < 0 ? (event.key === "ArrowDown" ? -1 : 0) : index;
      const next = event.key === "ArrowDown"
        ? (at + 1) % options.length
        : (at - 1 + options.length) % options.length;
      options[next]?.focus();
    } else if (event.key === "Home" || event.key === "End") {
      event.preventDefault();
      options[event.key === "Home" ? 0 : options.length - 1]?.focus();
    } else if (event.key === "Tab") {
      setOpen(false);
    }
  };

  return (
    <div ref={rootRef} class={`study-model-picker${extra ? ` ${extra}` : ""}${open ? " open" : ""}`}>
      <button
        type="button"
        ref={triggerRef}
        class="study-model-button"
        aria-label="Model"
        aria-haspopup="listbox"
        aria-expanded={open}
        disabled={disabled}
        data-value={value}
        onClick={() => (open ? closeList() : openList())}
        onKeyDown={(event: KeyboardEvent) => {
          if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            event.preventDefault();
            openList();
          }
        }}
      >
        <span class="study-model-value">{text}</span>
        <Icon name="chevron" size={13} />
      </button>
      {open ? (
        <div ref={listRef} class="study-model-list" role="listbox" aria-label="Models" onKeyDown={onListKeyDown}>
          {providers.length === 0 ? <div class="study-model-empty">No model set up</div> : null}
          {providers.map((option) => {
            const isSelected = option.id === value;
            return (
              <button
                type="button"
                key={option.id}
                role="option"
                aria-selected={isSelected}
                class={`study-model-option${isSelected ? " selected" : ""}`}
                data-value={option.id}
                tabIndex={isSelected || (!selected && providers[0]?.id === option.id) ? 0 : -1}
                onClick={() => choose(option.id)}
              >
                <span class="study-model-option-copy">
                  <span class="study-model-option-label">{option.label}</span>
                  <span class="study-model-option-model">{option.model}</span>
                </span>
                {isSelected ? <Icon name="check" size={14} /> : null}
              </button>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}

export default StudyModelPicker;
