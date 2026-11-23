import { useState } from "preact/hooks";

/**
 * A preformatted block that never silently drops text. The collapsed view is
 * bounded for readability; the complete available text remains one explicit
 * action away and is scrollable once expanded.
 */
export function BoundedPre(props: {
  text: string;
  limit: number;
  preClass: string;
  /** Human word for the content, e.g. "arguments" or "output". */
  noun: string;
}) {
  const [expanded, setExpanded] = useState(false);
  const full = props.text ?? "";
  const truncated = full.length > props.limit;
  const shown = truncated && !expanded ? full.slice(0, props.limit) : full;

  return (
    <div class="bounded-pre">
      <pre class={`${props.preClass}${expanded ? " bounded-pre-expanded" : ""}`}>{shown}</pre>
      {truncated ? (
        <div class="bounded-pre-note">
          <span>
            {expanded
              ? `Showing all ${full.length.toLocaleString()} characters of ${props.noun}.`
              : `Showing the first ${props.limit.toLocaleString()} of ${full.length.toLocaleString()} characters of ${props.noun}.`}
          </span>
          <button
            type="button"
            class="link"
            aria-expanded={expanded}
            onClick={() => setExpanded((value) => !value)}
          >
            {expanded ? `Show first ${props.limit.toLocaleString()}` : `Show all ${full.length.toLocaleString()} characters`}
          </button>
        </div>
      ) : null}
    </div>
  );
}

export default BoundedPre;
