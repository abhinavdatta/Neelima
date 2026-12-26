// .nelanguage — the official Neelima language-pack format (security
// contracts, localization Phase 1).
//
// A pack is a versioned, DATA-ONLY package:
//
//   Example.nelanguage (a zip archive)
//   ├── manifest.json
//   ├── translations/
//   │   └── <locale>.json
//   ├── preview.png            (optional)
//   └── LICENSE.txt            (optional)
//
// Phase 1 establishes the schema, the validation contracts and the pure
// validators below — including path-traversal, size, file-count and
// executable-content rejection. Phase 2 adds the full import/export
// workflow (OS file associations, single-instance handoff, import
// notifications) on top of these contracts. The validators operate on a
// plain file-list abstraction (path + byte size), so the same contract can
// be driven by a zip reader in Phase 2 and by tests today.
//
// Security posture:
// - No executable code may ship in a pack (no PE/ELF/Mach-O binaries, no
//   script files, no WASM).
// - Archive paths must stay inside the pack: absolute paths, Windows drive
//   letters, backslash separators and any ".." segment are rejected.
// - Archive and per-file sizes are capped before anything is parsed.
// - The manifest schema is strict: unknown required fields are errors.
// - Locale tags in the manifest must satisfy the same syntax contract as
//   settings (normalizeTag in i18n/index.ts).

export const LANGUAGE_PACK_FORMAT_VERSION = 1;
export const LANGUAGE_PACK_MANIFEST_PATH = "manifest.json";
export const LANGUAGE_PACK_PREVIEW_PATH = "preview.png";
export const LANGUAGE_PACK_LICENSE_PATH = "LICENSE.txt";
export const LANGUAGE_PACK_MAX_TOTAL_BYTES = 2 * 1024 * 1024;
export const LANGUAGE_PACK_MAX_FILE_BYTES = 1024 * 1024;
export const LANGUAGE_PACK_MAX_FILES = 64;

const FORBIDDEN_EXTENSIONS = [
  "exe", "dll", "so", "dylib", "msi", "com", "scr", "cpl",
  "bat", "cmd", "ps1", "vbs", "js", "mjs", "cjs", "wasm", "sh", "jar",
];

export interface LanguagePackManifest {
  /** Unique pack identifier, e.g. "com.example.hindi-community". */
  id: string;
  /** Display name of the pack. */
  name: string;
  /** Author or team that produced the pack. */
  author: string;
  /** BCP-47 locale the pack provides. */
  locale: string;
  /** Pack version (semantics chosen by the pack author). */
  packVersion: string;
  /** Translation format version — must equal LANGUAGE_PACK_FORMAT_VERSION. */
  translationFormatVersion: number;
  /** Minimum Neelima version the pack is compatible with. */
  minNeelimaVersion: string;
  /** Human description of the pack and its coverage. */
  description?: string;
}

export interface LanguagePackEntry {
  /** Path INSIDE the archive, forward-slash separated. */
  path: string;
  /** Uncompressed byte size of the entry. */
  bytes: number;
}

export type PackValidation = { ok: true; manifest: LanguagePackManifest } | { ok: false; errors: string[] };

export interface PackCheck {
  /** 0..=100 — translated catalog keys over expected keys, if the pack
   * supplies its coverage honestly. Phase 2 computes this from the
   * translations/<locale>.json file itself. */
  declaredCompleteness?: number;
}

const asTrimmedString = (value: unknown): string | null =>
  typeof value === "string" && value.trim().length > 0 ? value.trim() : null;

/** Accepts a plain version string like 1, "1", "2.3" or "2.3.0-rc1". */
function versionTuple(version: string): number[] {
  return String(version)
    .split(/[.\-+]/)
    .map((part) => (/^\d+$/.test(part) ? Number(part) : 0));
}

/** -1 when a < b, 0 when equal, 1 when a > b. */
export function compareVersions(a: string, b: string): number {
  const left = versionTuple(a);
  const right = versionTuple(b);
  const length = Math.max(left.length, right.length);
  for (let index = 0; index < length; index += 1) {
    const l = left[index] ?? 0;
    const r = right[index] ?? 0;
    if (l !== r) return l < r ? -1 : 1;
  }
  return 0;
}

/** Strict manifest schema validation. Returns every violation found. */
export function validateLanguagePackManifest(value: unknown): PackValidation {
  const errors: string[] = [];
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return { ok: false, errors: ["manifest must be a JSON object"] };
  }
  const record = value as Record<string, unknown>;

  const id = asTrimmedString(record.id);
  if (!id || !/^[a-zA-Z0-9][a-zA-Z0-9._-]{2,63}$/.test(id)) {
    errors.push("manifest.id must be 3-64 characters of letters, digits, dots, dashes or underscores");
  }
  const name = asTrimmedString(record.name);
  if (!name || name.length > 80) errors.push("manifest.name is required (max 80 characters)");
  const author = asTrimmedString(record.author);
  if (!author || author.length > 80) errors.push("manifest.author is required (max 80 characters)");

  // Locale tags reuse the exact syntax contract the settings validator
  // enforces (see normalizeTag) — validated here without importing the
  // settings module so this file stays dependency-free.
  const locale = asTrimmedString(record.locale);
  let localeOk = false;
  if (locale) {
    const subtags = locale.split("-");
    localeOk =
      locale.length <= 35 &&
      /^[a-zA-Z]{2,8}$/.test(subtags[0] ?? "") &&
      subtags.slice(1).every((subtag) => /^[a-zA-Z0-9]{1,8}$/.test(subtag));
  }
  if (!localeOk) errors.push("manifest.locale must be a BCP-47 tag like \"hi-IN\"");

  const packVersion = asTrimmedString(record.packVersion);
  if (!packVersion || !/^[0-9]+(\.[0-9]+){0,3}(-[a-zA-Z0-9.]+)?$/.test(packVersion)) {
    errors.push("manifest.packVersion must look like 1, 1.2 or 1.2.0-rc1");
  }

  const format = record.translationFormatVersion;
  if (typeof format !== "number" || !Number.isInteger(format)) {
    errors.push("manifest.translationFormatVersion must be an integer");
  } else if (format !== LANGUAGE_PACK_FORMAT_VERSION) {
    errors.push(
      `manifest.translationFormatVersion ${format} is not supported (this build supports ${LANGUAGE_PACK_FORMAT_VERSION})`,
    );
  }

  const minVersion = asTrimmedString(record.minNeelimaVersion);
  if (!minVersion || !/^[0-9]+(\.[0-9]+){0,3}(-[a-zA-Z0-9.]+)?$/.test(minVersion)) {
    errors.push("manifest.minNeelimaVersion must look like 2.9.0");
  }

  if (record.description !== undefined && (typeof record.description !== "string" || record.description.length > 400)) {
    errors.push("manifest.description must be a string of at most 400 characters");
  }

  if (errors.length > 0) return { ok: false, errors };
  return {
    ok: true,
    manifest: {
      id: id!,
      name: name!,
      author: author!,
      locale: locale!,
      packVersion: packVersion!,
      translationFormatVersion: format as number,
      minNeelimaVersion: minVersion!,
      ...(typeof record.description === "string" ? { description: record.description } : {}),
    },
  };
}

/** Parse manifest.json text safely (never throws). */
export function parseLanguagePackManifest(text: string): PackValidation {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    return { ok: false, errors: [`manifest.json is not valid JSON: ${String(error)}`] };
  }
  return validateLanguagePackManifest(parsed);
}

/** Reject archive entry paths that try to escape the pack directory. */
export function isSafePackPath(path: string): boolean {
  if (!path || path !== path.trim()) return false;
  if (path.includes("\\") || path.includes("\0")) return false;
  if (/^[a-zA-Z]:/.test(path)) return false; // Windows drive letter
  if (path.startsWith("/")) return false; // absolute path
  return path.split("/").every((segment) => segment !== "" && segment !== "." && segment !== "..");
}

/** Validate the archive entry list against the security contracts:
 * path safety, file-count cap, per-file and total size caps, required
 * files, and executable-content rejection. */
export function validatePackEntries(entries: LanguagePackEntry[], manifest: LanguagePackManifest): string[] {
  const errors: string[] = [];
  if (entries.length === 0) return ["pack is empty"];
  if (entries.length > LANGUAGE_PACK_MAX_FILES) {
    errors.push(`pack contains ${entries.length} files; the limit is ${LANGUAGE_PACK_MAX_FILES}`);
  }

  const total = entries.reduce((sum, entry) => sum + Math.max(0, entry.bytes), 0);
  if (total > LANGUAGE_PACK_MAX_TOTAL_BYTES) {
    errors.push(`pack is ${total} bytes; the limit is ${LANGUAGE_PACK_MAX_TOTAL_BYTES}`);
  }

  const paths = new Set<string>();
  for (const entry of entries) {
    if (!isSafePackPath(entry.path)) {
      errors.push(`unsafe archive path "${entry.path}"`);
      continue;
    }
    if (paths.has(entry.path)) {
      errors.push(`duplicate archive path "${entry.path}"`);
      continue;
    }
    paths.add(entry.path);
    if (entry.bytes > LANGUAGE_PACK_MAX_FILE_BYTES) {
      errors.push(`"${entry.path}" is ${entry.bytes} bytes; the per-file limit is ${LANGUAGE_PACK_MAX_FILE_BYTES}`);
    }
    const extension = entry.path.split(".").pop()?.toLowerCase() ?? "";
    if (FORBIDDEN_EXTENSIONS.includes(extension)) {
      errors.push(`executable content is forbidden: "${entry.path}"`);
    }
  }

  if (!paths.has(LANGUAGE_PACK_MANIFEST_PATH)) {
    errors.push(`pack is missing ${LANGUAGE_PACK_MANIFEST_PATH}`);
  }
  const translationPath = `translations/${manifest.locale}.json`;
  if (!paths.has(translationPath)) {
    errors.push(`pack is missing ${translationPath}`);
  }
  return [...new Set(errors)];
}

/** Compatibility check for the Languages page "Check compatibility" action. */
export function checkPackCompatibility(
  manifest: LanguagePackManifest,
  appVersion: string,
): { compatible: boolean; reason: string } {
  if (manifest.translationFormatVersion !== LANGUAGE_PACK_FORMAT_VERSION) {
    return {
      compatible: false,
      reason: `format version ${manifest.translationFormatVersion} is not supported (expected ${LANGUAGE_PACK_FORMAT_VERSION})`,
    };
  }
  if (compareVersions(appVersion, manifest.minNeelimaVersion) < 0) {
    return {
      compatible: false,
      reason: `this Neelima build (${appVersion}) is older than the pack requires (${manifest.minNeelimaVersion})`,
    };
  }
  return { compatible: true, reason: `compatible with Neelima ${appVersion}` };
}
