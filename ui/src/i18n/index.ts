// Centralized localization engine (localization Phase 1).
//
// - Central registry of bundled locales with stable identifiers.
// - Locale-aware string lookup with a guaranteed en-US fallback — a missing
//   string never renders blank, it renders English (or the key itself while
//   a surface is being built).
// - Parameter interpolation ({name}) and simple one/other pluralization
//   ("key@one" / "key@other"; CLDR category resolution for languages with
//   more plural forms is a Phase 2 upgrade, documented honestly).
// - Number and date formatting through Intl with the active locale.
// - Completeness tracking: the share of catalog keys a locale actually
//   defines, shown to the user on the Languages page.
// - RTL support: direction metadata per locale plus a resolver consumers
//   can apply to their surface container.
// - Language switching with subscribers, persisted to localStorage so the
//   choice survives restarts even before settings hydrate.
//
// The engine is deliberately free of Preact and Tauri imports so it can be
// unit-tested raw; the one hook that connects it to components lives in
// i18n/react.ts.

import { CATALOG_KEYS, ENGLISH, type CatalogKey } from "./catalog";
import { BUNDLED_TABLES, type LocaleTable } from "./locales";

export interface BundledLocale {
  /** BCP-47 tag — the stable identifier. */
  tag: string;
  /** English name. */
  name: string;
  /** Name in the language itself. */
  nativeName: string;
  /** Text direction for layout. */
  dir: "ltr" | "rtl";
}

/** English is listed first and is the guaranteed fallback. */
export const BUNDLED_LOCALES: BundledLocale[] = [
  { tag: "en-US", name: "English", nativeName: "English", dir: "ltr" },
  { tag: "hi-IN", name: "Hindi", nativeName: "हिन्दी", dir: "ltr" },
  { tag: "es-ES", name: "Spanish", nativeName: "Español", dir: "ltr" },
  { tag: "fr-FR", name: "French", nativeName: "Français", dir: "ltr" },
  { tag: "de-DE", name: "German", nativeName: "Deutsch", dir: "ltr" },
  { tag: "ja-JP", name: "Japanese", nativeName: "日本語", dir: "ltr" },
  { tag: "zh-CN", name: "Chinese (Simplified)", nativeName: "简体中文", dir: "ltr" },
  { tag: "pt-BR", name: "Portuguese (Brazil)", nativeName: "Português (Brasil)", dir: "ltr" },
  { tag: "ru-RU", name: "Russian", nativeName: "Русский", dir: "ltr" },
  { tag: "ar-SA", name: "Arabic", nativeName: "العربية", dir: "rtl" },
];

const FALLBACK_TAG = "en-US";
const STORAGE_KEY = "neelima.locale";

let activeTag: string = FALLBACK_TAG;
const subscribers = new Set<() => void>();

// Installed language packs (localization Phase 2/7): translations loaded from
// .nelanguage packages installed through the Rust-side installer. Memory
// only — the packs themselves persist on disk; this registry rebuilds from
// them on boot and after each install/remove.
const installedTables = new Map<string, LocaleTable>();

// Session-only draft preview used by the translation editor (Phase 7):
// overlays the editor's unsaved drafts on top of the active table so the
// author can see their work. Never persisted; cleared on toggle-off.
let draftPreviewTag: string | null = null;
let draftPreviewTable: Partial<Record<string, string>> | null = null;

/** BCP-47-lite syntax check — the same contract as Rust's is_valid_locale_tag:
 * a 2-8 letter language subtag, then alphanumeric subtags, capped at 35. */
export function normalizeTag(tag: string): string | null {
  const trimmed = String(tag ?? "").trim();
  if (!trimmed || trimmed.length > 35) return null;
  const subtags = trimmed.split("-");
  const language = subtags[0];
  if (!language || language.length < 2 || language.length > 8 || !/^[a-zA-Z]+$/.test(language)) return null;
  for (const subtag of subtags.slice(1)) {
    if (!subtag || subtag.length > 8 || !/^[a-zA-Z0-9]+$/.test(subtag)) return null;
  }
  return trimmed;
}

export function bundledLocale(tag: string): BundledLocale | null {
  return BUNDLED_LOCALES.find((locale) => locale.tag === tag) ?? null;
}

/** True when the tag is bundled OR provided by an installed pack. */
export function knownLocale(tag: string): boolean {
  return bundledLocale(tag) !== null || installedTables.has(tag);
}

/** Text direction for a tag (RTL for Arabic, everything bundled else LTR). */
export function dirFor(tag: string): "rtl" | "ltr" {
  if (bundledLocale(tag)?.dir === "rtl") return "rtl";
  // A future language pack can declare RTL by language subtag convention.
  return /^ar|^he|^fa|^ur/i.test(tag) ? "rtl" : "ltr";
}

export function getLocale(): string {
  return activeTag;
}

function readStoredTag(): string {
  try {
    const stored = globalThis.localStorage?.getItem(STORAGE_KEY);
    if (stored && normalizeTag(stored) && (bundledLocale(stored) || installedTables.has(stored))) return stored;
  } catch {
    // Storage may be unavailable during boot; the default applies.
  }
  return FALLBACK_TAG;
}

if (typeof globalThis.localStorage !== "undefined") {
  activeTag = readStoredTag();
}

/** Register one installed pack's translation table. If the active locale is
 * that tag (for example restored from localStorage before packs loaded),
 * subscribers are notified so the UI re-renders with real strings. */
export function registerInstalledTable(tag: string, table: LocaleTable): void {
  if (!normalizeTag(tag)) return;
  installedTables.set(tag, table);
  if (activeTag === tag) for (const notify of subscribers) notify();
}

/** Drop one installed pack's table (after removal). If it was active, fall
 * back to English so the UI never renders a dead locale. */
export function unregisterInstalledTable(tag: string): void {
  if (!installedTables.delete(tag)) return;
  if (activeTag === tag) {
    activeTag = FALLBACK_TAG;
    try {
      globalThis.localStorage?.setItem(STORAGE_KEY, FALLBACK_TAG);
    } catch {
      // Persistence is best-effort.
    }
  }
  for (const notify of subscribers) notify();
}

/** Tags provided by installed packs (not bundled). */
export function installedTags(): string[] {
  return [...installedTables.keys()];
}

/** The stored translation table for one locale (bundled or installed pack);
 * null when the locale is unknown. Read-only view for the translation
 * editor — mutate tables only through packs and drafts. */
export function tableForLocale(tag: string): LocaleTable | null {
  return tableFor(tag);
}

/** Turn the editor's draft preview on for one tag. */
export function setDraftPreview(tag: string, table: Record<string, string>): void {
  draftPreviewTag = normalizeTag(tag) ? tag : null;
  draftPreviewTable = table;
  for (const notify of subscribers) notify();
}

/** Turn the editor's draft preview off. */
export function clearDraftPreview(): void {
  if (draftPreviewTag === null && draftPreviewTable === null) return;
  draftPreviewTag = null;
  draftPreviewTable = null;
  for (const notify of subscribers) notify();
}

/** Switch the active locale. Bundled tags and installed pack tags are
 * accepted; unknown tags are refused. Returns true when applied. */
export function setLocale(tag: string): boolean {
  const clean = normalizeTag(tag);
  if (!clean || !(bundledLocale(clean) || installedTables.has(clean))) return false;
  if (clean !== activeTag) {
    activeTag = clean;
    try {
      globalThis.localStorage?.setItem(STORAGE_KEY, clean);
    } catch {
      // Persistence is best-effort; the in-memory locale still switches.
    }
    for (const notify of subscribers) notify();
  }
  return true;
}

/** Subscribe to locale switches; returns the unsubscribe function. */
export function subscribeLocale(listener: () => void): () => void {
  subscribers.add(listener);
  return () => subscribers.delete(listener);
}

/** Sync the engine with the persisted settings on boot (Settings wins over
 * the localStorage boot cache once it has actually loaded). Installed pack
 * locales are accepted. */
export function syncLocaleFromSettings(language: string): void {
  setLocale(normalizeTag(language) && (bundledLocale(language) || installedTables.has(language)) ? language : FALLBACK_TAG);
}

function tableFor(tag: string): LocaleTable | null {
  return BUNDLED_TABLES[tag] ?? installedTables.get(tag) ?? null;
}

function interpolate(template: string, params?: Record<string, string | number>): string {
  if (!params) return template;
  return template.replace(/\{([a-zA-Z0-9_]+)\}/g, (match, name: string) =>
    Object.prototype.hasOwnProperty.call(params, name) ? String(params[name]) : match
  );
}

/**
 * Look up one catalog string in the active locale, falling back to English
 * and then to the key itself. Interpolates {parameters} when provided.
 */
export function t(key: CatalogKey, params?: Record<string, string | number>): string {
  const localized = tableFor(activeTag)?.[key];
  const english = ENGLISH[key];
  let template = localized ?? english ?? key;
  // Editor draft preview: overlay unsaved drafts for the previewed tag only.
  if (draftPreviewTag === activeTag && draftPreviewTable && typeof draftPreviewTable[key] === "string") {
    template = draftPreviewTable[key] as string;
  }
  return interpolate(template, params);
}

/**
 * Plural lookup: resolves `key@one` / `key@other` against the active locale
 * (then English, then the plain key). Phase 1 supports the one/other split;
 * richer CLDR categories are documented as a Phase 2 upgrade.
 */
export function tPlural(
  key: string,
  count: number,
  params?: Record<string, string | number>,
): string {
  const variant = `${key}@${count === 1 ? "one" : "other"}`;
  const localized = tableFor(activeTag)?.[variant as CatalogKey] ?? tableFor(activeTag)?.[key as CatalogKey];
  const english = ENGLISH[variant as CatalogKey] ?? ENGLISH[key as CatalogKey];
  const template = localized ?? english ?? key;
  return interpolate(template, { ...params, count });
}

/** Locale-aware number formatting through Intl. */
export function formatNumber(value: number, options?: Intl.NumberFormatOptions): string {
  try {
    return new Intl.NumberFormat(activeTag, options).format(value);
  } catch {
    return String(value);
  }
}

/** Locale-aware date formatting through Intl. */
export function formatDate(value: number | Date, options?: Intl.DateTimeFormatOptions): string {
  try {
    return new Intl.DateTimeFormat(activeTag, options).format(value);
  } catch {
    return String(value);
  }
}

/** Translation completeness for one locale: the share of catalog keys the
 * table defines (English is always 100 percent). Works for installed packs
 * too once their table is registered. */
export function completeness(tag: string): { translated: number; total: number; percent: number } {
  const table = tag === FALLBACK_TAG ? ENGLISH : tableFor(tag);
  if (!table) return { translated: 0, total: CATALOG_KEYS.length, percent: 0 };
  const translated = CATALOG_KEYS.reduce(
    (sum, key) => (table[key] !== undefined ? sum + 1 : sum),
    0,
  );
  const total = CATALOG_KEYS.length;
  return { translated, total, percent: total ? Math.round((translated / total) * 100) : 0 };
}

export function isRtl(): boolean {
  return dirFor(activeTag) === "rtl";
}
