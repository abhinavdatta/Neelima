import { Icon } from "../../components/Icon";
import type { IconName } from "../../components/Icon";

export type MobileTab = "home" | "chats" | "library" | "practice";

const ITEMS: { id: MobileTab; label: string; icon: IconName }[] = [
  { id: "home", label: "Home", icon: "compass" },
  { id: "chats", label: "Chats", icon: "chat" },
  { id: "library", label: "Library", icon: "folder" },
  { id: "practice", label: "Practice", icon: "layers" },
];

/** Persistent touch navigation for the four Study destinations. Settings is
 *  kept in the top app bar, so it never takes a primary destination slot. */
export function StudyMobileNav({
  active,
  onSelect,
}: {
  active: MobileTab;
  onSelect: (tab: MobileTab) => void;
}) {
  return (
    <nav class="study-m-nav" aria-label="Study destinations">
      {ITEMS.map((item) => {
        const selected = active === item.id;
        return (
          <button
            key={item.id}
            type="button"
            class={`study-m-nav-item${selected ? " active" : ""}`}
            aria-current={selected ? "page" : undefined}
            onClick={() => onSelect(item.id)}
          >
            <span class="study-m-nav-icon" aria-hidden="true"><Icon name={item.icon} size={21} /></span>
            <span>{item.label}</span>
          </button>
        );
      })}
    </nav>
  );
}

export default StudyMobileNav;
