// Legal & Open Source: document registry and licence-inventory helpers.
//
// Everything here is generated at build time and bundled, so the section works
// with no network access and no IPC. Filtering lives in this module (rather
// than in the component) so it can be tested without mounting the UI.
import { LEGAL_DOCUMENTS, type LegalDocument } from "./documents.generated";
import {
  LICENCE_PACKAGES,
  LICENCE_SUMMARY,
  LICENCE_TEXTS,
  type LicencePackage,
  type LicenceSummary,
  type LicenceText,
} from "./licenses.generated";

export type LegalPageId = "terms" | "privacy" | "third-party" | "licences";

export interface LegalPage {
  id: LegalPageId;
  label: string;
  /** Short line shown under the page title. */
  summary: string;
}

export const LEGAL_PAGES: LegalPage[] = [
  { id: "terms", label: "Terms", summary: "The rules for using Neelima, including AI output and downloaded skills." },
  { id: "privacy", label: "Privacy", summary: "What stays on your computer, what leaves it, and how to delete it." },
  { id: "third-party", label: "Third-party", summary: "External services the app can contact, and who owns them." },
  { id: "licences", label: "Open source", summary: "Every distributed package, its version, licence and text." },
];

export const LEGAL_INVENTORY: readonly LicencePackage[] = LICENCE_PACKAGES;
export const LEGAL_LICENCE_TEXTS: readonly LicenceText[] = LICENCE_TEXTS;
export const LEGAL_SUMMARY: LicenceSummary = LICENCE_SUMMARY;

export function documentFor(id: LegalPageId): LegalDocument | undefined {
  return LEGAL_DOCUMENTS.find((doc) => doc.id === id);
}

/** Distinct licence ids actually selected by the inventory, sorted. */
export function licenceOptions(packages: readonly LicencePackage[] = LICENCE_PACKAGES): string[] {
  return [...new Set(packages.flatMap((pkg) => pkg.selected))].sort((a, b) => a.localeCompare(b));
}

export interface LicenceFilter {
  query?: string;
  licence?: string;
}

/**
 * Folds a string for searching: lower case, and every run of non-alphanumeric
 * characters (spaces, `_`, `-`, `.`, `/`, `@`, `+`) becomes one space. Package
 * names are written with all of these separators, and users type them
 * differently — "serde json", "serde-json" and "serde_json" are the same query.
 */
function normalizeForSearch(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

/**
 * Case-insensitive search over package name, version, declared licence,
 * selected licence ids, author, copyright and repository. Separator variants
 * and word order are tolerated, so "tauri apps" finds `@tauri-apps/api` and
 * "Apache 2.0" finds Apache-licensed packages. `licence` is an exact id
 * filter; "all" (or an empty value) disables it.
 */
export function filterLicencePackages(
  packages: readonly LicencePackage[],
  { query = "", licence = "all" }: LicenceFilter,
): LicencePackage[] {
  const tokens = normalizeForSearch(query).split(" ").filter(Boolean);
  // Tokens of one character only separate words ("2.0" -> "2", "0"); matching
  // them on their own would return almost the whole inventory.
  const significant = tokens.filter((token) => token.length > 1);
  return packages.filter((pkg) => {
    if (licence && licence !== "all" && !pkg.selected.includes(licence)) return false;
    if (tokens.length === 0) return true;
    const haystack = normalizeForSearch(
      [
        pkg.name,
        pkg.version,
        pkg.licence,
        pkg.selected.join(" "),
        pkg.author,
        pkg.copyright,
        pkg.repository,
        pkg.ecosystem,
      ].join(" "),
    );
    const phrase = tokens.join(" ");
    if (haystack.includes(phrase)) return true;
    if (haystack.replace(/ /g, "").includes(tokens.join(""))) return true;
    return significant.length > 0 && significant.every((token) => haystack.includes(token));
  });
}

export function licenceTextsFor(
  pkg: LicencePackage,
  texts: readonly LicenceText[] = LICENCE_TEXTS,
): LicenceText[] {
  return pkg.selected
    .map((id) => texts.find((text) => text.id === id))
    .filter((text): text is LicenceText => Boolean(text));
}

/** "MIT" or "MIT + Unicode-3.0" — what is actually distributed for a package. */
export function licenceLabel(pkg: LicencePackage): string {
  if (pkg.selected.length === 0) return pkg.licence ? `${pkg.licence} (unresolved)` : "No licence declared";
  return pkg.selected.join(" + ");
}

/** True when the declared expression offered a choice, so the label is a selection. */
export function isSelectedAlternative(pkg: LicencePackage): boolean {
  return pkg.selected.length > 0 && pkg.licence.trim() !== pkg.selected.join(" AND ");
}
