// AIQ-3E: searchable, provider-grouped chatbar model picker.
//
// Upgrades the chatbar's provider listbox (previously StudyModelPicker) with:
//   - search across provider, model and capability text
//   - provider-grouped options with capability badges, each badge carrying
//     its provenance (AIQ-3A) — unknown capabilities stay unknown
//   - a reasoning-effort control ONLY where a real control exists
//     (supportsEffortControl); browser adapters show an honest note instead
//   - a class-change warning before switching provider kinds (AIQ-3C):
//     privacy destination, capability and availability deltas, and the
//     no-silent-fallback rule
//
// Model switching never starts a new conversation: this component only
// changes the provider the composer will use, exactly like the picker it
// replaces. Accessibility follows StudyModelPicker (listbox roles, arrow
// navigation, outside-pointer close, Escape).
import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import { Icon } from "../Icon";
import {
  capabilityBadges,
  PROVENANCE_TITLES,
  switchWarningText,
  supportsEffortControl,
  type PickerOption,
} from "../../aiq/capabilities";

export type { PickerOption } from "../../aiq/capabilities";

export type PickerMode = "coding" | "study";
export type EffortLevel = "low" | "normal" | "high";

const GROUPS: Array<{ key: PickerOption["class"]; label: string }> = [
  { key: "api", label: "Hosted providers" },
  { key: "web", label: "Browser AI (extension)" },
  { key: "local", label: "Local models" },
  { key: "manual", label: "Manual relay" },
];

const MODE_LABEL: Record<PickerMode, string> = {
  coding: "Coding",
  study: "Study",
};

interface Props {
  options: PickerOption[];
  value: string;
  disabled?: boolean;
  /** Which mode this picker selects for — the other mode keeps its own model. */
  mode: PickerMode;
  onRefresh: () => void;
  onChange: (id: string) => void;
  /** Persist a reasoning-effort profile for the selected provider+mode.
   *  Omitted (or absent) when no real control exists for the selection. */
  onSetEffort?: (effort: EffortLevel) => Promise<void> | void;
  /** Confirm dialog for provider-class changes. Omitted in hosts without the
   *  shared ConfirmDialog (the picker then switches without the warning,
   *  matching the old behavior). */
  ask?: (title: string, message: string) => Promise<boolean>;
}

export function ChatModelPicker({ options, value, disabled, mode, onRefresh, onChange, onSetEffort, ask }: Props) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const searchRef = useRef<HTMLInputElement | null>(null);

  const selected = options.find((option) => option.id === value) ?? null;
  const text = selected
    ? `${selected.label}${selected.model ? ` · ${selected.model}` : ""}`
    : "No model set up";

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter((option) => {
      const hay = [
        option.label,
        option.model ?? "",
        ...capabilityBadges(option).map((badge) => `${badge.label} ${badge.provenance}`),
      ]
        .join(" ")
        .toLowerCase();
      return hay.includes(q);
    });
  }, [options, query]);

  const grouped = useMemo(() => {
    return GROUPS.map((group) => ({
      ...group,
      items: filtered.filter((option) => option.class === group.key),
    })).filter((group) => group.items.length > 0);
  }, [filtered]);

  const openList = () => {
    if (disabled) return;
    onRefresh();
    setQuery("");
    setOpen(true);
  };

  const closeList = (returnFocus = false) => {
    setOpen(false);
    if (returnFocus) triggerRef.current?.focus();
  };

  const choose = async (option: PickerOption) => {
    if (ask && selected && selected.class !== option.class) {
      const ok = await ask("Switch provider?", switchWarningText(selected, option));
      if (!ok) return;
    }
    onChange(option.id);
    setOpen(false);
    triggerRef.current?.focus();
  };

  const setEffort = async (effort: EffortLevel) => {
    if (!onSetEffort || busy) return;
    setBusy(true);
    try {
      await onSetEffort(effort);
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    if (!open) return;
    searchRef.current?.focus();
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
    const optionNodes = Array.from(listRef.current?.querySelectorAll<HTMLElement>(".aiq-model-option") ?? []);
    const index = optionNodes.indexOf(document.activeElement as HTMLElement);
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (!optionNodes.length) return;
      const at = index < 0 ? (event.key === "ArrowDown" ? -1 : 0) : index;
      const next = event.key === "ArrowDown"
        ? (at + 1) % optionNodes.length
        : (at - 1 + optionNodes.length) % optionNodes.length;
      optionNodes[next]?.focus();
    } else if (event.key === "Home" || event.key === "End") {
      event.preventDefault();
      optionNodes[event.key === "Home" ? 0 : optionNodes.length - 1]?.focus();
    } else if (event.key === "Tab") {
      setOpen(false);
    }
  };

  const effort = supportsEffortControl(selected ?? { id: "", label: "", class: "api" });
  const effortValue: EffortLevel | null =
    selected?.thinking === "low" || selected?.thinking === "normal" || selected?.thinking === "high"
      ? selected.thinking
      : null;

  return (
    <div ref={rootRef} class={`aiq-model-picker${open ? " open" : ""}`}>
      <button
        type="button"
        ref={triggerRef}
        class="study-model-button aiq-model-button"
        aria-label={`Model for ${MODE_LABEL[mode]} — ${text}`}
        aria-haspopup="dialog"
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
        <Icon name="blocks" size={13} />
        <span class="study-model-value">{text}</span>
        <Icon name="chevron" size={13} />
      </button>
      {open ? (
        <div ref={listRef} class="aiq-model-list" role="dialog" aria-label={`Model picker — ${MODE_LABEL[mode]} mode`} onKeyDown={onListKeyDown}>
          <div class="aiq-model-search">
            <Icon name="search" size={14} />
            <input
              ref={searchRef}
              type="text"
              value={query}
              placeholder="Search models — name, provider, capability…"
              aria-label="Search models"
              onInput={(event: any) => setQuery(event.currentTarget.value)}
            />
          </div>
          <div class="aiq-model-groups">
            {grouped.length === 0 ? <div class="study-model-empty">No model matches “{query}”.</div> : null}
            {grouped.map((group) => (
              <div key={group.key} class="aiq-model-group">
                <div class="aiq-model-group-label">{group.label}</div>
                {group.items.map((option) => {
                  const isSelected = option.id === value;
                  const badges = capabilityBadges(option);
                  return (
                    <button
                      type="button"
                      key={option.id}
                      role="option"
                      aria-selected={isSelected}
                      class={`aiq-model-option${isSelected ? " selected" : ""}`}
                      data-value={option.id}
                      tabIndex={isSelected || (!selected && grouped[0]?.items[0]?.id === option.id) ? 0 : -1}
                      onClick={() => void choose(option)}
                    >
                      <span class="aiq-model-copy">
                        <span class="aiq-model-name">
                          {option.label}
                          {option.model ? <span class="aiq-model-id"> · {option.model}</span> : null}
                        </span>
                        <span class="aiq-model-badges">
                          {badges.map((badge, index) => (
                            <span
                              key={`${badge.label}-${index}`}
                              class={`aiq-cap${badge.known ? "" : " unknown"}`}
                              title={`${badge.label} — ${PROVENANCE_TITLES[badge.provenance]}`}
                            >
                              {badge.label}
                            </span>
                          ))}
                        </span>
                      </span>
                      {isSelected ? <Icon name="check" size={14} /> : null}
                    </button>
                  );
                })}
              </div>
            ))}
          </div>
          <div class="aiq-model-foot">
            <div class="aiq-model-foot-row">
              <span class="aiq-foot-label">Model for</span>
              <span class="aiq-foot-mode">{MODE_LABEL[mode]}</span>
              <span class="aiq-foot-note">each mode keeps its own model — changing one never changes the other</span>
            </div>
            {selected && effort && onSetEffort ? (
              <div class="aiq-model-foot-row">
                <span class="aiq-foot-label">Effort</span>
                <div class="aiq-effort" role="group" aria-label="Reasoning effort">
                  {(["low", "normal", "high"] as EffortLevel[]).map((level) => (
                    <button
                      type="button"
                      key={level}
                      class={`aiq-effort-btn${effortValue === level ? " on" : ""}`}
                      aria-pressed={effortValue === level}
                      disabled={busy}
                      onClick={() => void setEffort(level)}
                    >
                      {level[0].toUpperCase() + level.slice(1)}
                    </button>
                  ))}
                </div>
                <span class="aiq-foot-note">forwarded as the model's reasoning profile where supported</span>
              </div>
            ) : null}
            {selected && !effort ? (
              <div class="aiq-effort-note">
                <Icon name="info" size={13} />
                <span>
                  {selected.class === "web"
                    ? "Browser AI exposes no reasoning-effort control — no effort setting is shown, and none will be pretended."
                    : "This model exposes no reasoning-effort control Neelima can drive — the setting would not change behavior, so it is not offered."}
                </span>
              </div>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}

export default ChatModelPicker;
