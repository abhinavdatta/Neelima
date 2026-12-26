// The one Preact binding for the localization engine: a hook that re-renders
// the consuming component when the locale switches. Kept in its own file so
// the engine itself (i18n/index.ts) stays Preact-free and raw-loadable.
import { useEffect, useState } from "preact/hooks";
import { getLocale, subscribeLocale } from "./index";

/** Re-render whenever the application locale changes. */
export function useLocale(): string {
  const [tag, setTag] = useState(getLocale());
  useEffect(() => subscribeLocale(() => setTag(getLocale())), []);
  return tag;
}
