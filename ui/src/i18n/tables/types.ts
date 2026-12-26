// Shared table type for the per-locale bundled tables (tables/<tag>.ts).
// Kept in its own module so a table file never imports the aggregator
// (locales.ts) — no import cycles.
import type { CatalogKey } from "../catalog";

/** A translation table; the engine test pins per-locale 100% key coverage. */
export type LocaleTable = Partial<Record<CatalogKey, string>>;
