#!/usr/bin/env node
// Generates the offline legal assets shown in Settings → Legal & Open Source:
//
//   ui/src/legal/documents.generated.ts   the docs/legal/*.md documents
//   ui/src/legal/licenses.generated.ts    distributed-package licence inventory
//
// Design notes:
//   - No network access. Licence texts come from src-tauri/licenses/*.txt, which
//     are the same files packaged with the installer.
//   - Only *distributed* dependencies are listed: the normal-dependency closure
//     of src-tauri, and non-dev packages from ui/package-lock.json. Build-only
//     and test-only packages are excluded rather than dumped into the shipped
//     inventory.
//   - Output is deterministic: sorted, no timestamps, stable formatting. Run
//     `npm run legal:check` to verify the checked-in files are current.
//   - Ambiguous licence expressions are reported, not guessed. A package whose
//     licence cannot be resolved is still listed, flagged, and given no text.

import { readFileSync, writeFileSync, readdirSync, existsSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const LICENSE_DIR = join(ROOT, "src-tauri", "licenses");
const LEGAL_DIR = join(ROOT, "docs", "legal");
const OUT_DIR = join(ROOT, "ui", "src", "legal");

// ---------------------------------------------------------------------------
// Licence texts
// ---------------------------------------------------------------------------

/** SPDX id -> packaged licence text file. */
const TEXT_FILES = {
  MIT: "MIT.txt",
  "MIT-0": "MIT-0.txt",
  ISC: "ISC.txt",
  "BSD-2-Clause": "BSD-2-Clause.txt",
  "BSD-3-Clause": "BSD-3-Clause.txt",
  "Apache-2.0": "Apache-2.0.txt",
  Zlib: "Zlib.txt",
  "MPL-2.0": "MPL-2.0.txt",
  "Unicode-3.0": "Unicode-3.0.txt",
  Unlicense: "Unlicense.txt",
  "CC0-1.0": "CC0-1.0.txt",
  "CDLA-Permissive-2.0": "CDLA-Permissive-2.0.txt",
  "PSF-2.0": "PSF-2.0.txt",
  "LicenseRef-MITNC-1.1": "LICENSE-Neelima.txt",
};

/** Titles used for the in-app licence filter and text headings. */
const TEXT_TITLES = {
  MIT: "MIT License",
  "MIT-0": "MIT No Attribution",
  ISC: "ISC License",
  "BSD-2-Clause": "BSD 2-Clause \"Simplified\" License",
  "BSD-3-Clause": "BSD 3-Clause \"New\" or \"Revised\" License",
  "Apache-2.0": "Apache License 2.0",
  Zlib: "zlib License",
  "MPL-2.0": "Mozilla Public License 2.0",
  "Unicode-3.0": "Unicode License V3",
  Unlicense: "The Unlicense",
  "CC0-1.0": "CC0 1.0 Universal",
  "CDLA-Permissive-2.0": "Community Data License Agreement — Permissive 2.0",
  "PSF-2.0": "Python Software Foundation License 2.0",
  "LicenseRef-MITNC-1.1": "MIT + No Capture License (MITNC-1.1)",
};

// Preference order used when an expression offers a choice (OR). MIT first, so
// dual MIT/Apache crates resolve consistently to one licence instead of
// claiming both are required.
const PREFERENCE = [
  "MIT",
  "MIT-0",
  "ISC",
  "BSD-2-Clause",
  "BSD-3-Clause",
  "Apache-2.0",
  "Zlib",
  "Unicode-3.0",
  "MPL-2.0",
  "Unlicense",
  "CC0-1.0",
  "CDLA-Permissive-2.0",
  "PSF-2.0",
];

// Package metadata sometimes uses a non-SPDX shorthand. These aliases are only
// used where the package's own licence file was inspected and matched; the
// alias is reported in the package's notes so the reader knows a choice was
// made. `duck@0.1.12` declares "BSD" and ships the two-clause BSD text.
const LICENCE_ALIASES = {
  BSD: { id: "BSD-2-Clause", note: 'Declared "BSD"; the package\'s licence file is the two-clause BSD text.' },
};

const normalize = (text) => text.replace(/\r\n/g, "\n");

function stripOuterParens(expression) {
  let value = expression.trim();
  while (value.startsWith("(") && value.endsWith(")")) {
    // Only strip when the outer parens actually wrap the whole expression.
    let depth = 0;
    let wraps = true;
    for (let i = 0; i < value.length; i += 1) {
      if (value[i] === "(") depth += 1;
      else if (value[i] === ")") {
        depth -= 1;
        if (depth === 0 && i !== value.length - 1) {
          wraps = false;
          break;
        }
      }
    }
    if (!wraps) break;
    value = value.slice(1, -1).trim();
  }
  return value;
}

function splitTopLevel(expression, operator) {
  const parts = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < expression.length; i += 1) {
    const char = expression[i];
    if (char === "(") depth += 1;
    else if (char === ")") depth -= 1;
    else if (depth === 0 && expression.startsWith(operator, i)) {
      parts.push(expression.slice(start, i));
      i += operator.length - 1;
      start = i + 1;
    }
  }
  parts.push(expression.slice(start));
  return parts.map((part) => part.trim()).filter(Boolean);
}

/**
 * Resolves an SPDX-like licence expression to the licence texts that must be
 * distributed. OR picks a single alternative; AND requires every conjunct.
 * Returns `{ texts, notes }` where unresolved alternatives are reported.
 */
function resolveLicence(raw) {
  const expression = stripOuterParens(String(raw || "").trim());
  if (!expression) {
    return { texts: [], notes: ["No licence declared in package metadata."] };
  }
  if (Object.hasOwn(TEXT_FILES, expression)) {
    return { texts: [expression], notes: [] };
  }
  if (/^(SEE LICENSE IN|LicenseRef-)/i.test(expression)) {
    return {
      texts: [],
      notes: [`Non-SPDX licence reference (${expression}); see the package itself.`],
    };
  }

  const notes = [];
  const conjuncts = splitTopLevel(expression, " AND ");
  const selected = [];

  for (const conjunct of conjuncts) {
    // "Apache-2.0 WITH LLVM-exception" -> use the base licence text.
    const withoutException = conjunct.split(/\s+WITH\s+/i)[0].trim();
    // Historical slash form ("MIT/Apache-2.0") means a choice, like OR.
    const alternatives = splitTopLevel(
      stripOuterParens(withoutException).replace(/\//g, " OR "),
      " OR ",
    )
      .map((part) => stripOuterParens(part))
      .map((id) => {
        const alias = LICENCE_ALIASES[id];
        if (!alias) return id;
        notes.push(alias.note);
        return alias.id;
      });

    const known = alternatives.filter((id) => Object.hasOwn(TEXT_FILES, id));
    const unknown = alternatives.filter((id) => !Object.hasOwn(TEXT_FILES, id));

    if (known.length === 0) {
      notes.push(
        `Licence "${conjunct}" is not in the bundled licence-text set; review the package before distributing it.`,
      );
      continue;
    }
    const chosen = PREFERENCE.find((id) => known.includes(id)) ?? known[0];
    if (!selected.includes(chosen)) selected.push(chosen);
    if (alternatives.length > 1) {
      // A choice was made, so say so. Including this for known alternatives
      // keeps dual-licensed packages honest instead of implying the licence
      // requires every option.
      notes.push(
        `Expression "${expression}" offers ${alternatives.join(", ")}; ${chosen} was selected.`,
      );
    }
  }

  return { texts: selected, notes };
}

function readTexts() {
  return Object.entries(TEXT_FILES)
    .filter(([id]) => Object.hasOwn(TEXT_TITLES, id))
    .map(([id, file]) => {
      const path = join(LICENSE_DIR, file);
      if (!existsSync(path)) throw new Error(`Missing licence text: ${path}`);
      return { id, spdx: id, title: TEXT_TITLES[id], text: normalize(readFileSync(path, "utf8")).trimEnd() };
    })
    .sort((a, b) => a.id.localeCompare(b.id));
}

// ---------------------------------------------------------------------------
// Cargo
// ---------------------------------------------------------------------------

function readCargoLock() {
  const path = join(ROOT, "Cargo.lock");
  const lock = {};
  for (const block of normalize(readFileSync(path, "utf8")).split("[[package]]").slice(1)) {
    const name = /^name = "(.+)"$/m.exec(block)?.[1];
    const version = /^version = "(.+)"$/m.exec(block)?.[1];
    if (name && version) lock[`${name}@${version}`] = true;
  }
  return lock;
}

function cargoMetadata() {
  const raw = execFileSync(
    "cargo",
    ["metadata", "--format-version", "1", "--manifest-path", join(ROOT, "src-tauri", "Cargo.toml")],
    { cwd: ROOT, encoding: "utf8", maxBuffer: 64 * 1024 * 1024, stdio: ["ignore", "pipe", "pipe"] },
  );
  return JSON.parse(raw);
}

function cargoPackages(lock) {
  const metadata = cargoMetadata();
  const byId = new Map(metadata.packages.map((pkg) => [pkg.id, pkg]));
  const nodeById = new Map(metadata.resolve.nodes.map((node) => [node.id, node]));

  // Normal-dependency closure only: build scripts and dev-dependencies are not
  // part of the shipped binary.
  const seen = new Set();
  const stack = [metadata.resolve.root];
  while (stack.length > 0) {
    const id = stack.pop();
    if (seen.has(id)) continue;
    seen.add(id);
    const node = nodeById.get(id);
    if (!node) continue;
    for (const dep of node.deps ?? []) {
      const kinds = dep.dep_kinds ?? [];
      if (kinds.some((kind) => !kind.kind || kind.kind === "normal")) stack.push(dep.pkg);
    }
  }

  const packages = [];
  for (const id of seen) {
    const pkg = byId.get(id);
    if (!pkg) continue;
    const key = `${pkg.name}@${pkg.version}`;
    if (!lock[key] && pkg.name !== "neelima") {
      throw new Error(`Cargo metadata lists ${key} which Cargo.lock does not; regenerate the lockfile first.`);
    }
    // Neelima itself declares its licence with Cargo's `license-file` (the
    // MIT + No Capture License, MITNC-1.1) instead of an SPDX `license` field.
    const declared = pkg.license || (pkg.license_file ? "LicenseRef-MITNC-1.1" : "");
    const { texts, notes } = resolveLicence(declared);
    packages.push({
      ecosystem: "cargo",
      name: pkg.name,
      version: pkg.version,
      licence: declared,
      selected: texts,
      author: (pkg.authors ?? []).join("; "),
      repository: pkg.repository || "",
      copyright: "",
      notes,
    });
  }
  return packages;
}

// ---------------------------------------------------------------------------
// npm
// ---------------------------------------------------------------------------

const LICENSE_FILE_PATTERN = /^(licen[cs]e|copying|copyright)(\.(md|txt|markdown))?$/i;

function npmPackages() {
  const path = join(ROOT, "ui", "package-lock.json");
  const lock = JSON.parse(normalize(readFileSync(path, "utf8")));
  const packages = [];

  for (const [key, meta] of Object.entries(lock.packages ?? {})) {
    if (!key) continue; // the root project entry
    if (meta.dev) continue; // not bundled in the shipped frontend
    const name = key.slice(key.lastIndexOf("node_modules/") + "node_modules/".length);
    const installed = join(ROOT, "ui", key);
    let manifest = {};
    if (existsSync(join(installed, "package.json"))) {
      try {
        manifest = JSON.parse(readFileSync(join(installed, "package.json"), "utf8"));
      } catch {
        manifest = {};
      }
    }
    const licence = typeof meta.license === "string" ? meta.license : (meta.license?.type ?? "");

    let copyright = "";
    try {
      const files = existsSync(installed) ? readdirSync(installed) : [];
      const licenceFile = files.find((file) => LICENSE_FILE_PATTERN.test(file));
      if (licenceFile) {
        const body = normalize(readFileSync(join(installed, licenceFile), "utf8"));
        copyright = body
          .split("\n")
          .map((line) => line.trim())
          .find((line) => /^copyright\b/i.test(line)) ?? "";
      }
    } catch {
      copyright = "";
    }

    const repository =
      typeof manifest.repository === "string"
        ? manifest.repository
        : (manifest.repository?.url ?? "").replace(/^git\+/, "").replace(/\.git$/, "");

    const { texts, notes } = resolveLicence(licence);
    packages.push({
      ecosystem: "npm",
      name,
      version: meta.version ?? manifest.version ?? "",
      licence,
      selected: texts,
      author: typeof manifest.author === "string" ? manifest.author : (manifest.author?.name ?? ""),
      repository,
      copyright,
      notes,
    });
  }
  return packages;
}

// ---------------------------------------------------------------------------
// Documents
// ---------------------------------------------------------------------------

const DOCUMENTS = [
  { id: "terms", file: "TERMS.md" },
  { id: "privacy", file: "PRIVACY.md" },
  { id: "third-party", file: "THIRD-PARTY.md" },
  { id: "readme", file: "README.md" },
];

function parseFrontMatter(body, file) {
  const match = /^---\n([\s\S]*?)\n---\n/.exec(body);
  if (!match) throw new Error(`${file} is missing its front-matter block.`);
  const meta = {};
  for (const line of match[1].split("\n")) {
    const entry = /^([a-z][a-z-]*):\s*(.*)$/i.exec(line.trim());
    if (entry) meta[entry[1].toLowerCase()] = entry[2].trim();
  }
  for (const required of ["title", "version", "status", "effective", "updated"]) {
    if (!meta[required]) throw new Error(`${file} front matter is missing "${required}".`);
  }
  return { meta, body: body.slice(match[0].length) };
}

function legalDocuments() {
  return DOCUMENTS.map(({ id, file }) => {
    const path = join(LEGAL_DIR, file);
    if (!existsSync(path)) throw new Error(`Missing legal document: ${path}`);
    const { meta, body } = parseFrontMatter(normalize(readFileSync(path, "utf8")), file);
    return {
      id,
      file,
      title: meta.title,
      version: meta.version,
      status: meta.status,
      effective: meta.effective,
      updated: meta.updated,
      changes: meta.changes || "Initial draft.",
      body: body.trimEnd(),
    };
  });
}

// ---------------------------------------------------------------------------
// Output
// ---------------------------------------------------------------------------

const HEADER = "// Generated by scripts/generate-legal.mjs — do not edit by hand.\n// Run `npm run legal:generate` after changing docs/legal, Cargo.lock or ui/package-lock.json.\n\n";

function renderDocuments(documents) {
  return `${HEADER}export interface LegalDocument {
  id: string;
  file: string;
  title: string;
  version: string;
  status: string;
  effective: string;
  updated: string;
  changes: string;
  body: string;
}

export const LEGAL_DOCUMENTS: LegalDocument[] = ${JSON.stringify(documents, null, 2)};
`;
}

function renderLicences(packages, texts) {
  const sorted = [...packages].sort(
    (a, b) => a.ecosystem.localeCompare(b.ecosystem) || a.name.localeCompare(b.name) || a.version.localeCompare(b.version),
  );
  const summary = {
    cargo: sorted.filter((pkg) => pkg.ecosystem === "cargo").length,
    npm: sorted.filter((pkg) => pkg.ecosystem === "npm").length,
    needsReview: sorted.filter((pkg) => pkg.selected.length === 0).length,
    licenceIds: [...new Set(sorted.flatMap((pkg) => pkg.selected))].sort(),
  };
  return `${HEADER}export interface LicenceText {
  id: string;
  spdx: string;
  title: string;
  text: string;
}

export interface LicencePackage {
  ecosystem: "cargo" | "npm";
  name: string;
  version: string;
  /** Licence expression exactly as declared by the package. */
  licence: string;
  /** Licence text ids distributed for this package (one per AND conjunct). */
  selected: string[];
  author: string;
  repository: string;
  copyright: string;
  /** Anything the reader must not assume, e.g. an unresolved alternative. */
  notes: string[];
}

export interface LicenceSummary {
  cargo: number;
  npm: number;
  needsReview: number;
  licenceIds: string[];
}

export const LICENCE_TEXTS: LicenceText[] = ${JSON.stringify(texts, null, 2)};

export const LICENCE_PACKAGES: LicencePackage[] = ${JSON.stringify(sorted, null, 2)};

export const LICENCE_SUMMARY: LicenceSummary = ${JSON.stringify(summary, null, 2)};
`;
}

function writeOrCheck(path, content, check) {
  if (check) {
    const current = existsSync(path) ? normalize(readFileSync(path, "utf8")) : "";
    if (current !== content) {
      console.error(`stale: ${path}`);
      return false;
    }
    console.log(`ok: ${path}`);
    return true;
  }
  writeFileSync(path, content);
  console.log(`wrote: ${path} (${Buffer.byteLength(content)} bytes, sha256 ${createHash("sha256").update(content).digest("hex").slice(0, 12)})`);
  return true;
}

function main() {
  const check = process.argv.includes("--check");
  const lock = readCargoLock();
  const packages = [...cargoPackages(lock), ...npmPackages()];
  const texts = readTexts();
  const documents = legalDocuments();

  const ok = [
    writeOrCheck(join(OUT_DIR, "documents.generated.ts"), renderDocuments(documents), check),
    writeOrCheck(join(OUT_DIR, "licenses.generated.ts"), renderLicences(packages, texts), check),
  ].every(Boolean);

  const needsReview = packages.filter((pkg) => pkg.selected.length === 0);
  if (needsReview.length > 0) {
    console.log(`\n${needsReview.length} package(s) need review:`);
    for (const pkg of needsReview) console.log(`  - ${pkg.ecosystem} ${pkg.name}@${pkg.version}: ${pkg.licence || "(none)"}`);
  }
  if (!ok) process.exit(1);
}

main();
