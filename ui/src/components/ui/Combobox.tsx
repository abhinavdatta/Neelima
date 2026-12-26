// Themed combobox: an editable input with a listbox popup built from buttons.
// Unlike a native <datalist>, the popup uses Verde tokens and opens upward
// above the field (like the Study model picker), so it stays visible near the
// bottom of a scrolling dialog. Options may carry small capability tags shown
// beside the option name.
import { useEffect, useRef, useState } from "preact/hooks";
import { Icon } from "../Icon";

export type ComboboxOption = string | { value: string; tags?: string[] };

export interface ComboboxProps {
  value: string;
  options: ComboboxOption[];
  onChange: (value: string) => void;
  ariaLabel: string;
  placeholder?: string;
  disabled?: boolean;
  class?: string;
  /** Shown inside the popup when `options` is empty. */
  emptyLabel?: string;
  /** Called on Enter when no option is highlighted (for example to save). */
  onEnter?: () => void;
  /** Increment this value to open the list when fresh options arrive (for example after Load models). */
  openSignal?: number;
}

let sequence = 0;

export function Combobox(props: ComboboxProps) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const listId = useRef(`ui-combobox-${++sequence}`).current;
  const lastSignal = useRef<number | undefined>(props.openSignal);
  const options = (props.options ?? []).map((option) =>
    typeof option === "string" ? { value: option, tags: [] as string[] } : { value: option.value, tags: option.tags ?? [] },
  );
  const listOpen = open && !props.disabled;

  const close = () => {
    setOpen(false);
    setActive(-1);
  };

  useEffect(() => {
    if (props.openSignal === undefined || props.openSignal === lastSignal.current) return;
    if (props.disabled || !options.length) return;
    lastSignal.current = props.openSignal;
    setOpen(true);
    setActive(0);
  }, [props.openSignal, props.disabled, options.length]);

  useEffect(() => {
    if (!listOpen) return;
    const onPointerDown = (event: Event) => {
      const target = event.target as Node | null;
      if (target && !rootRef.current?.contains(target)) close();
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [listOpen]);

  useEffect(() => {
    if (!listOpen || active < 0) return;
    const option = document.getElementById(`${listId}-opt-${active}`);
    if (option && typeof option.scrollIntoView === "function") option.scrollIntoView({ block: "nearest" });
  }, [listOpen, active, listId]);

  const choose = (value: string) => {
    props.onChange(value);
    close();
  };

  const move = (delta: number) => {
    if (props.disabled) return;
    if (!listOpen) setOpen(true);
    if (!options.length) return;
    setActive((current) => {
      if (current < 0) return delta > 0 ? 0 : options.length - 1;
      return (current + delta + options.length) % options.length;
    });
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      move(event.key === "ArrowDown" ? 1 : -1);
    } else if (event.key === "Enter") {
      if (listOpen && active >= 0 && options[active]) {
        event.preventDefault();
        choose(options[active].value);
      } else {
        props.onEnter?.();
      }
    } else if (event.key === "Escape") {
      if (listOpen) {
        event.preventDefault();
        event.stopPropagation();
        close();
      }
    } else if (event.key === "Tab") {
      if (listOpen) close();
    }
  };

  return (
    <div ref={rootRef} class={`ui-combobox${listOpen ? " open" : ""}${props.class ? ` ${props.class}` : ""}`}>
      <input
        ref={inputRef}
        type="text"
        role="combobox"
        aria-label={props.ariaLabel}
        aria-expanded={listOpen}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={listOpen && active >= 0 ? `${listId}-opt-${active}` : undefined}
        autocomplete="off"
        spellcheck={false}
        placeholder={props.placeholder}
        value={props.value}
        disabled={props.disabled}
        onInput={(event: any) => {
          props.onChange(event.currentTarget.value);
          if (options.length && !listOpen) setOpen(true);
          setActive(-1);
        }}
        onFocus={() => {
          if (options.length && !props.disabled) setOpen(true);
        }}
        onKeyDown={onKeyDown}
      />
      <button
        type="button"
        class="ui-combobox-toggle"
        aria-label={`Show ${props.ariaLabel} options`}
        aria-haspopup="listbox"
        aria-expanded={listOpen}
        tabIndex={-1}
        disabled={props.disabled}
        onClick={() => {
          if (props.disabled) return;
          if (listOpen) {
            close();
            return;
          }
          setOpen(true);
          inputRef.current?.focus();
        }}
      >
        <Icon name="chevron" size={14} />
      </button>
      {listOpen ? (
        <div id={listId} class="ui-combobox-list" role="listbox" aria-label={`${props.ariaLabel} options`}>
          {options.length === 0 ? (
            <div class="ui-combobox-empty">{props.emptyLabel ?? "No options"}</div>
          ) : (
            options.map((option, index) => {
              const selected = option.value === props.value;
              return (
                <button
                  type="button"
                  key={`${option.value}-${index}`}
                  id={`${listId}-opt-${index}`}
                  role="option"
                  aria-selected={selected}
                  tabIndex={-1}
                  class={`ui-combobox-option${selected ? " selected" : ""}${index === active ? " active" : ""}`}
                  onMouseDown={(event: MouseEvent) => event.preventDefault()}
                  onMouseEnter={() => setActive(index)}
                  onClick={() => choose(option.value)}
                >
                  <span class="ui-combobox-option-text">{option.value}</span>
                  <span class="ui-combobox-option-meta">
                    {option.tags.length ? (
                      <span class="ui-combobox-tags" title="Capability tags are inferred from the model id.">
                        {option.tags.map((tag) => (
                          <span key={tag} class={`ui-combobox-tag tag-${tag.toLowerCase()}`}>{tag}</span>
                        ))}
                      </span>
                    ) : null}
                    {selected ? <Icon name="check" size={13} /> : null}
                  </span>
                </button>
              );
            })
          )}
        </div>
      ) : null}
    </div>
  );
}

export default Combobox;
