// Shared loading indicator (Phase 3Q-3c, audit G-5). One skeleton bar plus a
// short label, so "working" looks the same in the file tree, the editor host
// and the marketplace instead of three different text-only notices.
import type { ComponentChildren } from "preact";

export interface LoadingProps {
  /** Short status, present participle: "Loading workspace…". */
  label: string;
  class?: string;
  children?: ComponentChildren;
}

export function Loading(props: LoadingProps) {
  return (
    <div
      class={props.class ? `loading-row ${props.class}` : "loading-row"}
      role="status"
      aria-busy="true"
      aria-live="polite"
    >
      <span class="loading-bar" aria-hidden="true" />
      <span class="loading-label">{props.label}</span>
      {props.children}
    </div>
  );
}

export default Loading;
