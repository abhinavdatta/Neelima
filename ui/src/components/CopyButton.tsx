import { useEffect, useRef, useState } from "preact/hooks";
import { copyText } from "../chatText";

type CopyState = "idle" | "copying" | "copied" | "failed";

export function CopyButton(props: {
  text: string;
  label?: string;
  class?: string;
  /** Compact controls sit inside a message action row or code header. */
  compact?: boolean;
}) {
  const [state, setState] = useState<CopyState>("idle");
  const [error, setError] = useState<string | null>(null);
  const timer = useRef<number | null>(null);

  useEffect(() => () => {
    if (timer.current !== null) clearTimeout(timer.current);
  }, []);

  const reset = () => {
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      setState("idle");
      setError(null);
    }, 2400) as unknown as number;
  };

  const copy = async () => {
    if (state === "copying") return;
    // A previous result's reset timer must not overwrite this attempt's state.
    if (timer.current !== null) {
      clearTimeout(timer.current);
      timer.current = null;
    }
    setState("copying");
    setError(null);
    const result = await copyText(props.text);
    setState(result.ok ? "copied" : "failed");
    setError(result.ok ? null : result.error ?? "Clipboard write failed.");
    reset();
  };

  const label =
    state === "copying"
      ? "Copying…"
      : state === "copied"
        ? "Copied"
        : state === "failed"
          ? "Copy failed"
          : props.label ?? "Copy";

  return (
    <button
      type="button"
      class={`copy-button ${props.compact ? "copy-button-compact" : ""} ${state === "copied" ? "copy-button-ok" : ""} ${state === "failed" ? "copy-button-failed" : ""} ${props.class ?? ""}`}
      disabled={state === "copying"}
      aria-label={state === "failed" ? `${props.label ?? "Copy"} failed: ${error ?? "clipboard write failed"}` : label}
      aria-live="polite"
      title={state === "failed" ? error ?? "Clipboard write failed." : props.label ?? "Copy"}
      onClick={() => void copy()}
    >
      {label}
    </button>
  );
}

export default CopyButton;
