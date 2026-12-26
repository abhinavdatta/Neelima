// Bundled locale tables aggregator (localization Phase 5).
//
// Each table lives in tables/<tag>.ts as a real, full-catalog translation.
// The engine test pins per-locale 100% key coverage; completeness reporting
// (i18n/index.ts) still counts the catalog keys each table defines, so the
// number shown to the user stays honest if the catalog grows later.
//
// English (en-US) stays the identity table: the catalog itself IS English,
// and it is the guaranteed fallback at lookup time.
import type { CatalogKey } from "./catalog";
import { TABLE as HI_IN_TABLE } from "./tables/hi-IN";
import { TABLE as ES_ES_TABLE } from "./tables/es-ES";
import { TABLE as FR_FR_TABLE } from "./tables/fr-FR";
import { TABLE as DE_DE_TABLE } from "./tables/de-DE";
import { TABLE as JA_JP_TABLE } from "./tables/ja-JP";
import { TABLE as ZH_CN_TABLE } from "./tables/zh-CN";
import { TABLE as PT_BR_TABLE } from "./tables/pt-BR";
import { TABLE as RU_RU_TABLE } from "./tables/ru-RU";
import { TABLE as AR_SA_TABLE } from "./tables/ar-SA";

export type { LocaleTable } from "./tables/types";
import type { LocaleTable } from "./tables/types";

/** English (en-US) — identity table; the guaranteed fallback language. */
export const EN_US: LocaleTable = {};

/** Hindi (hi-IN). */
export const HI_IN: LocaleTable = HI_IN_TABLE;
/** Spanish (es-ES). */
export const ES_ES: LocaleTable = ES_ES_TABLE;
/** French (fr-FR). */
export const FR_FR: LocaleTable = FR_FR_TABLE;
/** German (de-DE). */
export const DE_DE: LocaleTable = DE_DE_TABLE;
/** Japanese (ja-JP). */
export const JA_JP: LocaleTable = JA_JP_TABLE;
/** Chinese Simplified (zh-CN). */
export const ZH_CN: LocaleTable = ZH_CN_TABLE;
/** Portuguese Brazil (pt-BR). */
export const PT_BR: LocaleTable = PT_BR_TABLE;
/** Russian (ru-RU). */
export const RU_RU: LocaleTable = RU_RU_TABLE;
/** Arabic (ar-SA). */
export const AR_SA: LocaleTable = AR_SA_TABLE;

/** All bundled locale tables keyed by tag. en-US is the identity table. */
export const BUNDLED_TABLES: Record<string, LocaleTable> = {
  "en-US": EN_US,
  "hi-IN": HI_IN,
  "es-ES": ES_ES,
  "fr-FR": FR_FR,
  "de-DE": DE_DE,
  "ja-JP": JA_JP,
  "zh-CN": ZH_CN,
  "pt-BR": PT_BR,
  "ru-RU": RU_RU,
  "ar-SA": AR_SA,
};

/** Type-level guard: every table must address catalog keys. */
export type CatalogKeyCheck = CatalogKey;
