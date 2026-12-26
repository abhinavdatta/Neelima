// Editor tab strip: document tabs with close buttons, Edge-style groups,
// drag reorder/grouping, delayed hover preview and horizontal overflow.
import { Fragment } from "preact";
import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import { Icon } from "../Icon";
import { ContextMenu, type ContextMenuItem } from "../ContextMenu";
import { tabBarClass, tabClass } from "../../uiPrimitives";
import { TAB_COLORS, normalizeTabColor, type TabColorId, type TabGroup } from "../../editorTabs";
import type { TabPreviewMeta } from "../../tabPreview";

export interface TabGroupRef {
  id: string;
  name: string;
  color: TabColorId;
  collapsed?: boolean;
}

export interface TabItem {
  id: string;
  label: string;
  title?: string;
  dirty?: boolean;
  color?: TabColorId | null;
  group?: TabGroupRef | null;
  /** Structured English metadata for the hover preview card (no raw text). */
  meta?: TabPreviewMeta;
  customLabel?: string;
  fileName?: string;
}

export interface TabsProps {
  items: TabItem[];
  active: string;
  ariaLabel: string;
  onActivate: (id: string) => void;
  onClose?: (id: string) => void;
  class?: string;
  groups?: TabGroup[];
  onRenameTab?: (id: string, name: string) => void;
  onSetTabColor?: (id: string, color: TabColorId | null) => void;
  onAssignTabGroup?: (id: string, groupId: string | null) => void;
  onCreateGroup?: (id: string, name: string, color: TabColorId) => void;
  onRenameGroup?: (groupId: string, name: string) => void;
  onSetGroupColor?: (groupId: string, color: TabColorId) => void;
  onDeleteGroup?: (groupId: string) => void;
  onToggleGroup?: (groupId: string, collapsed: boolean) => void;
  onReorderTab?: (fromId: string, targetId: string, place: "before" | "after") => void;
}

interface OptionsState {
  id: string;
  left: number;
  top: number;
}

interface HoverState {
  id: string;
  left: number;
  top: number;
}

interface MenuState {
  x: number;
  y: number;
  id?: string;
  groupId?: string;
}

const HOVER_DELAY_MS = 500;

function formatPreviewBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function Tabs(props: TabsProps) {
  const [hover, setHover] = useState<HoverState | null>(null);
  const [options, setOptions] = useState<OptionsState | null>(null);
  const [menu, setMenu] = useState<MenuState | null>(null);
  const [tabNameDraft, setTabNameDraft] = useState("");
  const [groupNameDraft, setGroupNameDraft] = useState("");
  const [newGroupName, setNewGroupName] = useState("");
  const [newGroupColor, setNewGroupColor] = useState<TabColorId>("grey");
  const [dragId, setDragId] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<{ id: string; place: "before" | "after" } | null>(null);
  const [overflow, setOverflow] = useState({ left: false, right: false });
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const previewRef = useRef<HTMLDivElement | null>(null);
  const stripRef = useRef<HTMLDivElement | null>(null);
  const shellRef = useRef<HTMLDivElement | null>(null);
  const hoverTimer = useRef<number | null>(null);
  const focusGroupName = useRef(false);
  const groupNameRef = useRef<HTMLInputElement | null>(null);
  const groups = props.groups ?? [];
  const optionItem = options ? props.items.find((item) => item.id === options.id) ?? null : null;
  const hoverItem = hover ? props.items.find((item) => item.id === hover.id) ?? null : null;
  const editable = Boolean(props.onRenameTab || props.onSetTabColor || props.onAssignTabGroup || props.onCreateGroup);

  // Display grouped tabs together: a group chip sits at the left of its tabs.
  type DisplayEntry = { kind: "group"; group: TabGroupRef; items: TabItem[] } | { kind: "tab"; item: TabItem };
  const display: DisplayEntry[] = [];
  const seenGroups = new Set<string>();
  for (const item of props.items) {
    if (item.group) {
      if (seenGroups.has(item.group.id)) continue;
      seenGroups.add(item.group.id);
      display.push({ kind: "group", group: item.group, items: props.items.filter((entry) => entry.group?.id === item.group?.id) });
    } else {
      display.push({ kind: "tab", item });
    }
  }

  const clearHoverTimer = () => {
    if (hoverTimer.current !== null) {
      window.clearTimeout(hoverTimer.current);
      hoverTimer.current = null;
    }
  };
  const dismissHover = () => {
    clearHoverTimer();
    setHover(null);
  };

  const schedulePreview = (item: TabItem, element: HTMLElement) => {
    clearHoverTimer();
    if (options || menu || dragId) return;
    if (item.id === props.active) {
      setHover(null);
      return;
    }
    const rect = element.getBoundingClientRect();
    hoverTimer.current = window.setTimeout(() => {
      hoverTimer.current = null;
      if (item.id === props.active) return;
      const width = 320;
      const viewport = typeof window === "undefined" ? width + 16 : window.innerWidth;
      const left = Math.max(8, Math.min(rect.left, viewport - width - 8));
      setHover({ id: item.id, left, top: rect.bottom + 6 });
    }, HOVER_DELAY_MS);
  };

  const openOptions = (item: TabItem, x: number, y: number, focusGroup = false) => {
    dismissHover();
    setMenu(null);
    const width = 280;
    const viewport = typeof window === "undefined" ? width + 16 : window.innerWidth;
    const left = Math.max(8, Math.min(x, viewport - width - 8));
    setOptions({ id: item.id, left, top: Math.max(8, y) });
    setTabNameDraft(item.customLabel ?? "");
    setGroupNameDraft(item.group?.name ?? "");
    setNewGroupName("");
    setNewGroupColor("grey");
    focusGroupName.current = focusGroup;
  };

  const closeOptions = () => setOptions(null);

  useEffect(() => {
    if (!options) return;
    const onPointerDown = (event: Event) => {
      const target = event.target as Node | null;
      if (!target) return;
      if (popoverRef.current?.contains(target)) return;
      if ((target as HTMLElement).closest?.(".editor-tab-menu")) return;
      if ((target as HTMLElement).closest?.(".context-menu")) return;
      setOptions(null);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      setOptions(null);
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [options]);

  useEffect(() => {
    if (!hover) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") { event.preventDefault(); dismissHover(); }
    };
    const onScroll = () => dismissHover();
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("resize", onScroll);
    window.addEventListener("scroll", onScroll, true);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("resize", onScroll);
      window.removeEventListener("scroll", onScroll, true);
    };
  }, [hover]);

  useLayoutEffect(() => {
    const preview = previewRef.current;
    if (!preview || !hover) return;
    const rect = preview.getBoundingClientRect();
    const maxLeft = Math.max(8, window.innerWidth - rect.width - 8);
    const maxTop = Math.max(8, window.innerHeight - rect.height - 8);
    preview.style.left = `${Math.max(8, Math.min(hover.left, maxLeft))}px`;
    preview.style.top = `${Math.max(8, Math.min(hover.top, maxTop))}px`;
  }, [hover]);

  useEffect(() => {
    if (!options || !focusGroupName.current) return;
    if (!optionItem?.group) return;
    focusGroupName.current = false;
    queueMicrotask(() => {
      groupNameRef.current?.focus();
      groupNameRef.current?.select();
    });
  }, [options, optionItem?.group?.id]);

  const optionGroupId = optionItem?.group?.id ?? "";
  useEffect(() => {
    if (!options) return;
    const item = props.items.find((entry) => entry.id === options.id);
    setGroupNameDraft(item?.group?.name ?? "");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [options?.id, optionGroupId]);

  // Expand a collapsed group when one of its tabs becomes active.
  useEffect(() => {
    const activeItem = props.items.find((item) => item.id === props.active);
    const group = activeItem?.group;
    if (group?.collapsed) props.onToggleGroup?.(group.id, false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.active, props.items]);

  // Keep the active tab visible in the horizontal strip.
  useEffect(() => {
    const strip = stripRef.current;
    if (!strip) return;
    const active = strip.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]');
    if (active && typeof active.scrollIntoView === "function") {
      active.scrollIntoView({ block: "nearest", inline: "nearest" });
    }
  }, [props.active, props.items.length, options]);

  const measureOverflow = () => {
    const strip = stripRef.current;
    if (!strip) return;
    const left = strip.scrollLeft > 2;
    const right = strip.scrollLeft + strip.clientWidth < strip.scrollWidth - 2;
    setOverflow((current) => (current.left === left && current.right === right ? current : { left, right }));
  };

  useEffect(() => {
    const strip = stripRef.current;
    if (!strip) return;
    measureOverflow();
    const onScroll = () => measureOverflow();
    strip.addEventListener("scroll", onScroll, { passive: true });
    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined") {
      observer = new ResizeObserver(() => measureOverflow());
      observer.observe(strip);
    }
    window.addEventListener("resize", measureOverflow);
    return () => {
      strip.removeEventListener("scroll", onScroll);
      observer?.disconnect();
      window.removeEventListener("resize", measureOverflow);
    };
  }, [props.items.length, props.groups?.length]);

  useEffect(() => {
    const strip = stripRef.current;
    if (!strip) return;
    const onWheel = (event: WheelEvent) => {
      if (strip.scrollWidth <= strip.clientWidth) return;
      if (Math.abs(event.deltaY) <= Math.abs(event.deltaX)) return;
      event.preventDefault();
      strip.scrollLeft += event.deltaY;
    };
    strip.addEventListener("wheel", onWheel, { passive: false });
    return () => strip.removeEventListener("wheel", onWheel);
  }, []);

  useEffect(() => () => clearHoverTimer(), []);

  const scrollStrip = (direction: number) => {
    const strip = stripRef.current;
    if (!strip) return;
    strip.scrollBy({ left: direction * Math.max(160, strip.clientWidth * 0.6), behavior: "smooth" });
  };

  const commitTabName = () => {
    if (!options || !props.onRenameTab) return;
    props.onRenameTab(options.id, tabNameDraft);
  };
  const commitGroupName = () => {
    if (!optionItem?.group || !props.onRenameGroup) return;
    props.onRenameGroup(optionItem.group.id, groupNameDraft);
  };

  const runMenu = (action: () => void) => {
    setMenu(null);
    action();
  };

  const tabMenuItems = (item: TabItem): ContextMenuItem[] => [
    { id: "rename", label: "Rename tab…", section: "Tab", onSelect: () => runMenu(() => openOptions(item, menu?.x ?? 12, menu?.y ?? 12)) },
    {
      id: "new-group",
      label: "Add tab to new group",
      disabled: !props.onCreateGroup,
      disabledReason: "Tab groups are not available here.",
      onSelect: () => runMenu(() => {
        const name = `Group ${groups.length + 1}`;
        const color = TAB_COLORS[groups.length % TAB_COLORS.length].id;
        focusGroupName.current = true;
        openOptions(item, menu?.x ?? 12, menu?.y ?? 12, true);
        props.onCreateGroup?.(item.id, name, color);
      }),
    },
    {
      id: "existing-group",
      label: "Add to existing group",
      disabled: groups.length === 0,
      disabledReason: "No groups yet. Create a new group first.",
      children: groups.map((group) => ({
        id: `group-${group.id}`,
        label: group.name,
        onSelect: () => runMenu(() => props.onAssignTabGroup?.(item.id, group.id)),
      })),
    },
    {
      id: "remove-group",
      label: "Remove from group",
      disabled: !item.group,
      disabledReason: "This tab is not in a group.",
      onSelect: () => runMenu(() => props.onAssignTabGroup?.(item.id, null)),
    },
    {
      id: "ungroup",
      label: "Ungroup",
      disabled: !item.group,
      disabledReason: "This tab is not in a group.",
      onSelect: () => runMenu(() => { if (item.group) props.onDeleteGroup?.(item.group.id); }),
    },
    ...(props.onClose ? [{ id: "close", label: "Close tab", section: "Close", onSelect: () => runMenu(() => props.onClose?.(item.id)) }] : []),
  ];

  const groupMenuItems = (group: TabGroupRef): ContextMenuItem[] => {
    const first = props.items.find((item) => item.group?.id === group.id);
    return [
      {
        id: "rename-group",
        label: "Rename group…",
        disabled: !first,
        onSelect: () => runMenu(() => { if (first) openOptions(first, menu?.x ?? 12, menu?.y ?? 12, true); }),
      },
      {
        id: "group-color",
        label: "Change colour",
        children: TAB_COLORS.map((color) => ({
          id: `color-${color.id}`,
          label: color.label,
          onSelect: () => runMenu(() => props.onSetGroupColor?.(group.id, color.id)),
        })),
      },
      {
        id: "toggle-group",
        label: group.collapsed ? "Expand group" : "Collapse group",
        onSelect: () => runMenu(() => props.onToggleGroup?.(group.id, !group.collapsed)),
      },
      {
        id: "delete-group",
        label: "Ungroup",
        section: "Group",
        onSelect: () => runMenu(() => props.onDeleteGroup?.(group.id)),
      },
    ];
  };

  const renderTab = (item: TabItem) => {
    const isOptionsOpen = options?.id === item.id;
    const drop = dropTarget?.id === item.id ? dropTarget.place : null;
    return (
      <span
        key={item.id}
        role="tab"
        tabIndex={item.id === props.active ? 0 : -1}
        aria-selected={item.id === props.active}
        title={item.title ?? item.label}
        draggable
        data-tab-color={item.color ?? undefined}
        data-tab-group={item.group?.id}
        data-drop={drop ?? undefined}
        class={tabClass({ active: item.id === props.active, dirty: item.dirty })}
        onClick={() => { dismissHover(); props.onActivate(item.id); }}
        onContextMenu={(event: MouseEvent) => {
          event.preventDefault();
          event.stopPropagation();
          dismissHover();
          setMenu({ x: event.clientX, y: event.clientY, id: item.id });
        }}
        onDragStart={(event: DragEvent) => {
          dismissHover();
          setMenu(null);
          setDragId(item.id);
          try {
            event.dataTransfer?.setData("text/plain", item.id);
            if (event.dataTransfer) event.dataTransfer.effectAllowed = "move";
          } catch { /* jsdom or restricted drag data */ }
        }}
        onDragEnd={() => { setDragId(null); setDropTarget(null); }}
        onDragOver={(event: DragEvent) => {
          if (!dragId || dragId === item.id) return;
          event.preventDefault();
          if (event.dataTransfer) event.dataTransfer.dropEffect = "move";
          const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
          const place: "before" | "after" = event.clientX < rect.left + rect.width / 2 ? "before" : "after";
          setDropTarget((current) => (current?.id === item.id && current.place === place ? current : { id: item.id, place }));
        }}
        onDrop={(event: DragEvent) => {
          if (!dragId || dragId === item.id) return;
          event.preventDefault();
          event.stopPropagation();
          const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
          const place = dropTarget?.id === item.id ? dropTarget.place : (event.clientX < rect.left + rect.width / 2 ? "before" : "after");
          const from = dragId;
          setDragId(null);
          setDropTarget(null);
          props.onReorderTab?.(from, item.id, place);
        }}
        onMouseEnter={(event: any) => schedulePreview(item, event.currentTarget as HTMLElement)}
        onMouseLeave={() => { if (hover?.id === item.id) dismissHover(); else clearHoverTimer(); }}
        onKeyDown={(event: KeyboardEvent) => {
          if (event.target !== event.currentTarget) return;
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            props.onActivate(item.id);
            return;
          }
          if (event.key === "ContextMenu" || (event.key === "F10" && event.shiftKey)) {
            event.preventDefault();
            event.stopPropagation();
            const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
            setMenu({ x: rect.left, y: rect.bottom, id: item.id });
            return;
          }
          if (event.key !== "ArrowRight" && event.key !== "ArrowLeft" && event.key !== "Home" && event.key !== "End") return;
          const strip = (event.currentTarget as HTMLElement).closest('[role="tablist"]');
          const tabs = Array.from(strip?.querySelectorAll<HTMLElement>('[role="tab"]') ?? []);
          const index = tabs.indexOf(event.currentTarget as HTMLElement);
          if (index < 0 || tabs.length === 0) return;
          event.preventDefault();
          let next = index;
          if (event.key === "ArrowRight") next = (index + 1) % tabs.length;
          else if (event.key === "ArrowLeft") next = (index - 1 + tabs.length) % tabs.length;
          else if (event.key === "Home") next = 0;
          else next = tabs.length - 1;
          if (next === index) return;
          tabs[next].focus();
          const nextItem = props.items.find((entry) => entry.id === tabs[next].getAttribute("data-tab-id"));
          if (nextItem) props.onActivate(nextItem.id);
        }}
        data-tab-id={item.id}
      >
        <span class="editor-tab-name">{item.label}</span>
        {item.dirty ? (
          <span class="editor-tab-dot" aria-label="Unsaved changes" title="Unsaved changes">●</span>
        ) : null}
        {editable ? (
          <button
            type="button"
            class="editor-tab-menu"
            aria-label={`Tab options for ${item.label}`}
            title="Tab name, colour and group"
            aria-haspopup="dialog"
            aria-expanded={isOptionsOpen}
            onClick={(event: any) => {
              event.stopPropagation();
              if (isOptionsOpen) closeOptions();
              else {
                const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
                openOptions(item, rect.left, rect.bottom + 6);
              }
            }}
          >
            <Icon name="more" size={12} />
          </button>
        ) : null}
        {props.onClose ? (
          <button
            class="editor-tab-close"
            aria-label={`Close ${item.label}${item.dirty ? " (unsaved changes)" : ""}`}
            title="Close tab"
            onClick={(event: any) => {
              event.stopPropagation();
              dismissHover();
              if (isOptionsOpen) closeOptions();
              props.onClose?.(item.id);
            }}
          >
            ×
          </button>
        ) : null}
      </span>
    );
  };

  return (
    <div class="editor-tabs-shell" ref={shellRef}>
      {overflow.left ? (
        <button type="button" class="editor-tabs-scroll editor-tabs-scroll-left" aria-label="Scroll tabs left" title="Scroll tabs left" onClick={() => scrollStrip(-1)}>‹</button>
      ) : null}
      <div
        ref={stripRef}
        class={tabBarClass(props.class)}
        role="tablist"
        aria-label={props.ariaLabel}
        onDragOver={(event: DragEvent) => { if (dragId) event.preventDefault(); }}
        onDrop={(event: DragEvent) => {
          if (!dragId) return;
          const target = event.target as HTMLElement | null;
          if (target?.closest?.('[role="tab"], .editor-tab-group-pill')) return;
          event.preventDefault();
          const from = dragId;
          setDragId(null);
          setDropTarget(null);
          props.onAssignTabGroup?.(from, null);
        }}
      >
        {display.map((entry) => {
          if (entry.kind === "tab") return renderTab(entry.item);
          const group = entry.group;
          const collapsed = group.collapsed === true;
          return (
            <Fragment key={`group-${group.id}`}>
              <button
                type="button"
                class={`editor-tab-group-pill${collapsed ? " is-collapsed" : ""}`}
                data-tab-color={group.color}
                aria-expanded={!collapsed}
                aria-label={`${group.name} group, ${entry.items.length} ${entry.items.length === 1 ? "tab" : "tabs"}`}
                title={`${group.name} · click to ${collapsed ? "expand" : "collapse"}`}
                onClick={() => props.onToggleGroup?.(group.id, !collapsed)}
                onContextMenu={(event: MouseEvent) => {
                  event.preventDefault();
                  event.stopPropagation();
                  dismissHover();
                  setMenu({ x: event.clientX, y: event.clientY, groupId: group.id });
                }}
                onDragOver={(event: DragEvent) => { if (dragId) { event.preventDefault(); event.stopPropagation(); } }}
                onDrop={(event: DragEvent) => {
                  if (!dragId) return;
                  event.preventDefault();
                  event.stopPropagation();
                  const from = dragId;
                  setDragId(null);
                  setDropTarget(null);
                  props.onAssignTabGroup?.(from, group.id);
                }}
              >
                <i class="editor-tab-group-dot" />
                <span class="editor-tab-group-name">{group.name}</span>
                <span class="editor-tab-group-count">{entry.items.length}</span>
                <span class={`editor-tab-group-chevron${collapsed ? " is-collapsed" : ""}`} aria-hidden="true">⌄</span>
              </button>
              {collapsed ? null : entry.items.map((item) => renderTab(item))}
            </Fragment>
          );
        })}
      </div>
      {overflow.right ? (
        <button type="button" class="editor-tabs-scroll editor-tabs-scroll-right" aria-label="Scroll tabs right" title="Scroll tabs right" onClick={() => scrollStrip(1)}>›</button>
      ) : null}
      {hoverItem && hover ? (
        <div ref={previewRef} class="editor-tab-preview" role="tooltip" style={`left:${hover.left}px; top:${hover.top}px`}>
          <div class="editor-tab-preview-head">
            <span class="editor-tab-preview-name">{hoverItem.label}</span>
            {hoverItem.dirty ? <span class="editor-tab-preview-dirty">Unsaved changes</span> : null}
          </div>
          <div class="editor-tab-preview-path">{hoverItem.title ?? hoverItem.label}</div>
          {hoverItem.meta ? (
            <div class="editor-tab-preview-meta">
              <div class="editor-tab-preview-row">
                <span class="editor-tab-preview-k">Language</span>
                <span class="editor-tab-preview-v">{hoverItem.meta.language}</span>
              </div>
              <div class="editor-tab-preview-row">
                <span class="editor-tab-preview-k">Lines</span>
                <span class="editor-tab-preview-v">{hoverItem.meta.empty ? "Empty file" : hoverItem.meta.lines.toLocaleString()}</span>
              </div>
              <div class="editor-tab-preview-row">
                <span class="editor-tab-preview-k">Size</span>
                <span class="editor-tab-preview-v">{formatPreviewBytes(hoverItem.meta.bytes)}</span>
              </div>
            </div>
          ) : null}
        </div>
      ) : null}
      {menu && menu.id ? (
        <ContextMenu
          x={menu.x}
          y={menu.y}
          label="Tab actions"
          class="editor-tab-context-menu"
          onClose={() => setMenu(null)}
          items={tabMenuItems(props.items.find((item) => item.id === menu.id) ?? props.items[0]).filter(Boolean)}
        />
      ) : null}
      {menu && menu.groupId ? (
        <ContextMenu
          x={menu.x}
          y={menu.y}
          label="Tab group actions"
          class="editor-tab-context-menu"
          onClose={() => setMenu(null)}
          items={groupMenuItems(groups.find((g) => g.id === menu.groupId) ?? { id: menu.groupId, name: "Group", color: "grey" })}
        />
      ) : null}
      {options && optionItem ? (
        <div
          ref={popoverRef}
          class="editor-tab-options"
          role="dialog"
          aria-label={`Options for ${optionItem.label}`}
          style={`left:${options.left}px; top:${options.top}px`}
        >
          <label class="editor-tab-options-field">
            <span>Tab name</span>
            <input
              type="text"
              class="editor-tab-options-input"
              aria-label="Tab name"
              maxLength={40}
              placeholder={optionItem.fileName ?? optionItem.label}
              value={tabNameDraft}
              onInput={(event: any) => setTabNameDraft(event.currentTarget.value)}
              onKeyDown={(event: KeyboardEvent) => {
                if (event.key === "Enter") { event.preventDefault(); commitTabName(); }
              }}
              onBlur={commitTabName}
            />
          </label>
          <div class="editor-tab-options-field">
            <span>Tab colour</span>
            <div class="editor-tab-color-row" role="group" aria-label="Tab colour">
              <button
                type="button"
                class={`editor-tab-swatch editor-tab-swatch-none${!optionItem.color ? " active" : ""}`}
                aria-label="No tab colour"
                aria-pressed={!optionItem.color}
                onClick={() => props.onSetTabColor?.(optionItem.id, null)}
              >×</button>
              {TAB_COLORS.map((color) => (
                <button
                  type="button"
                  key={color.id}
                  class={`editor-tab-swatch${optionItem.color === color.id ? " active" : ""}`}
                  data-tab-color={color.id}
                  aria-label={`${color.label} tab colour`}
                  aria-pressed={optionItem.color === color.id}
                  onClick={() => props.onSetTabColor?.(optionItem.id, color.id)}
                ></button>
              ))}
            </div>
          </div>
          <div class="editor-tab-options-field">
            <span>Group</span>
            <div class="editor-tab-group-list" role="group" aria-label="Tab group">
              <button
                type="button"
                class={`editor-tab-group-choice${!optionItem.group ? " active" : ""}`}
                aria-pressed={!optionItem.group}
                onClick={() => props.onAssignTabGroup?.(optionItem.id, null)}
              >No group</button>
              {groups.map((group) => (
                <button
                  type="button"
                  key={group.id}
                  class={`editor-tab-group-choice${optionItem.group?.id === group.id ? " active" : ""}`}
                  data-tab-color={group.color}
                  aria-pressed={optionItem.group?.id === group.id}
                  onClick={() => props.onAssignTabGroup?.(optionItem.id, group.id)}
                ><i class="editor-tab-group-dot" />{group.name}</button>
              ))}
            </div>
          </div>
          {optionItem.group ? (
            <div class="editor-tab-options-field">
              <span>Group name and colour</span>
              <div class="editor-tab-group-edit">
                <input
                  ref={groupNameRef}
                  type="text"
                  class="editor-tab-options-input"
                  aria-label="Group name"
                  maxLength={32}
                  value={groupNameDraft}
                  onInput={(event: any) => setGroupNameDraft(event.currentTarget.value)}
                  onKeyDown={(event: KeyboardEvent) => {
                    if (event.key === "Enter") { event.preventDefault(); commitGroupName(); }
                  }}
                  onBlur={commitGroupName}
                />
                <button
                  type="button"
                  class="editor-tab-group-delete"
                  aria-label={`Delete group ${optionItem.group.name}`}
                  onClick={() => props.onDeleteGroup?.(optionItem.group!.id)}
                >Delete</button>
              </div>
              <div class="editor-tab-color-row" role="group" aria-label="Group colour">
                {TAB_COLORS.map((color) => (
                  <button
                    type="button"
                    key={color.id}
                    class={`editor-tab-swatch${optionItem.group?.color === color.id ? " active" : ""}`}
                    data-tab-color={color.id}
                    aria-label={`${color.label} group colour`}
                    aria-pressed={optionItem.group?.color === color.id}
                    onClick={() => props.onSetGroupColor?.(optionItem.group!.id, color.id)}
                  ></button>
                ))}
              </div>
            </div>
          ) : null}
          <div class="editor-tab-options-field">
            <span>New group</span>
            <div class="editor-tab-group-new">
              <input
                type="text"
                class="editor-tab-options-input"
                aria-label="New group name"
                maxLength={32}
                placeholder="Group name"
                value={newGroupName}
                onInput={(event: any) => setNewGroupName(event.currentTarget.value)}
              />
              <div class="editor-tab-color-row" role="group" aria-label="New group colour">
                {TAB_COLORS.map((color) => (
                  <button
                    type="button"
                    key={color.id}
                    class={`editor-tab-swatch${newGroupColor === color.id ? " active" : ""}`}
                    data-tab-color={color.id}
                    aria-label={`${color.label} new group colour`}
                    aria-pressed={newGroupColor === color.id}
                    onClick={() => setNewGroupColor(color.id)}
                  ></button>
                ))}
              </div>
              <button
                type="button"
                class="editor-tab-group-create"
                disabled={!newGroupName.trim()}
                onClick={() => {
                  if (!newGroupName.trim()) return;
                  props.onCreateGroup?.(optionItem.id, newGroupName, newGroupColor);
                  setNewGroupName("");
                  setNewGroupColor("grey");
                }}
              >Create group</button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export default Tabs;
