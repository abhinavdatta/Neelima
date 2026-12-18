#!/usr/bin/env node
// Generates the standalone HTML copies of the authoritative legal drafts that
// are bundled into the Windows installer and opened from the Welcome screen.
//
// Source of truth: docs/legal/PRIVACY.md and docs/legal/TERMS.md. This script
// does not add, remove or rewrite legal text. It renders the existing
// documents into a readable local page so the packaged installer can open
// them in the default browser without a network request.
//
// Output:
//   src-tauri/installer/legal/privacy.html
//   src-tauri/installer/legal/terms.html
//
// Run `node scripts/generate-installer-legal.mjs --check` to verify the
// checked-in copies are current.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const OUT_DIR = join(ROOT, "src-tauri", "installer", "legal");

const DOCUMENTS = [
  {
    id: "privacy",
    source: "docs/legal/PRIVACY.md",
    output: "privacy.html",
    navLabel: "Privacy Policy",
  },
  {
    id: "terms",
    source: "docs/legal/TERMS.md",
    output: "terms.html",
    navLabel: "Terms and Conditions",
  },
];

const check = process.argv.includes("--check");

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function inline(value) {
  const codes = [];
  let text = escapeHtml(value).replace(/`([^`]+)`/g, (_, code) => {
    const token = `\u0000${codes.length}\u0000`;
    codes.push(`<code>${escapeHtml(code)}</code>`);
    return token;
  });
  text = text.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  text = text.replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '<a href="$2" rel="noopener noreferrer">$1</a>');
  return text.replace(/\u0000(\d+)\u0000/g, (_, index) => codes[Number(index)]);
}

function parseFrontMatter(source) {
  const match = source.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n/);
  if (!match) return { meta: {}, body: source };
  const meta = {};
  for (const line of match[1].split(/\r?\n/)) {
    const separator = line.indexOf(":");
    if (separator <= 0) continue;
    const key = line.slice(0, separator).trim();
    const value = line.slice(separator + 1).trim();
    if (key) meta[key] = value;
  }
  return { meta, body: source.slice(match[0].length) };
}

function isTableSeparator(line) {
  return /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)+\|?\s*$/.test(line);
}

function splitTableRow(line) {
  let row = line.trim();
  if (row.startsWith("|")) row = row.slice(1);
  if (row.endsWith("|")) row = row.slice(0, -1);
  return row.split("|").map((cell) => cell.trim());
}

function renderTable(rows) {
  const header = rows[0] ? splitTableRow(rows[0]) : [];
  const body = rows.slice(2);
  return [
    "<table>",
    `<thead><tr>${header.map((cell) => `<th>${inline(cell)}</th>`).join("")}</tr></thead>`,
    "<tbody>",
    ...body.map((line) => `<tr>${splitTableRow(line).map((cell) => `<td>${inline(cell)}</td>`).join("")}</tr>`),
    "</tbody>",
    "</table>",
  ].join("\n");
}

function renderMarkdown(source) {
  const lines = source.replace(/\r\n/g, "\n").split("\n");
  const out = [];
  let i = 0;
  let slug = 0;

  while (i < lines.length) {
    const line = lines[i];

    if (/^\s*$/.test(line)) {
      i += 1;
      continue;
    }

    const heading = line.match(/^(#{1,6})\s+(.*)$/);
    if (heading) {
      const level = heading[1].length;
      slug += 1;
      out.push(`<h${level} id="section-${slug}">${inline(heading[2])}</h${level}>`);
      i += 1;
      continue;
    }

    if (/^\s*\|/.test(line) && i + 1 < lines.length && isTableSeparator(lines[i + 1])) {
      const rows = [];
      while (i < lines.length && /^\s*\|/.test(lines[i])) {
        rows.push(lines[i]);
        i += 1;
      }
      out.push(renderTable(rows));
      continue;
    }

    if (/^>\s?/.test(line)) {
      const quote = [];
      while (i < lines.length && /^>\s?/.test(lines[i])) {
        quote.push(lines[i].replace(/^>\s?/, ""));
        i += 1;
      }
      out.push(`<blockquote><p>${inline(quote.join(" "))}</p></blockquote>`);
      continue;
    }

    const unordered = line.match(/^\s*-\s+(.*)$/);
    const ordered = line.match(/^\s*\d+\.\s+(.*)$/);
    if (unordered || ordered) {
      const isOrdered = Boolean(ordered);
      const items = [];
      while (i < lines.length) {
        const current = lines[i];
        const item = isOrdered ? current.match(/^\s*\d+\.\s+(.*)$/) : current.match(/^\s*-\s+(.*)$/);
        if (item) {
          items.push(item[1].trim());
          i += 1;
          continue;
        }
        if (/^\s*$/.test(current)) break;
        if (/^\s{2,}\S/.test(current) && items.length) {
          items[items.length - 1] += ` ${current.trim()}`;
          i += 1;
          continue;
        }
        break;
      }
      const tag = isOrdered ? "ol" : "ul";
      out.push(`<${tag}>${items.map((item) => `<li>${inline(item)}</li>`).join("")}</${tag}>`);
      continue;
    }

    if (/^\s*---+\s*$/.test(line)) {
      out.push("<hr />");
      i += 1;
      continue;
    }

    const paragraph = [line.trim()];
    i += 1;
    while (i < lines.length && !/^\s*$/.test(lines[i])) {
      const next = lines[i];
      if (/^(#{1,6})\s+/.test(next) || /^\s*\|/.test(next) || /^>\s?/.test(next)
        || /^\s*-\s+/.test(next) || /^\s*\d+\.\s+/.test(next) || /^\s*---+\s*$/.test(next)) break;
      paragraph.push(next.trim());
      i += 1;
    }
    out.push(`<p>${inline(paragraph.join(" "))}</p>`);
  }

  return out.join("\n");
}

function renderDocument(doc, source) {
  const { meta, body } = parseFrontMatter(source);
  const rendered = renderMarkdown(body);
  const nav = DOCUMENTS.map((entry) =>
    entry.id === doc.id
      ? `<span aria-current="page">${escapeHtml(entry.navLabel)}</span>`
      : `<a href="${entry.output}">${escapeHtml(entry.navLabel)}</a>`
  ).join('<span class="sep" aria-hidden="true">·</span>');

  const chips = [
    meta.version ? `<span class="chip">Version ${escapeHtml(meta.version)}</span>` : "",
    meta.status ? `<span class="chip chip-draft">${escapeHtml(meta.status)}</span>` : "",
    meta.effective ? `<span class="chip">Effective: ${escapeHtml(meta.effective)}</span>` : "",
    meta.updated ? `<span class="chip">Updated ${escapeHtml(meta.updated)}</span>` : "",
  ].filter(Boolean).join("\n      ");

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Neelima — ${escapeHtml(meta.title || doc.navLabel)}</title>
<style>
  :root {
    color-scheme: dark;
    --canvas: #101613;
    --surface: #161d19;
    --surface-2: #1c2420;
    --ink: #e9efe9;
    --ink-2: #d3ded6;
    --muted: #98a79d;
    --line: #26312b;
    --line-2: #33413a;
    --mint: #172a20;
    --mint-line: #2b4a39;
    --accent: #35d495;
    --accent-deep: #22c07d;
    --warn: #e5a13d;
    --ui: "Inter", "Segoe UI", system-ui, -apple-system, sans-serif;
    --display: "Space Grotesk", "Inter", "Segoe UI", system-ui, sans-serif;
    --mono: "JetBrains Mono", ui-monospace, "Cascadia Mono", Consolas, monospace;
  }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    background: var(--canvas);
    color: var(--ink-2);
    font: 400 15px/1.65 var(--ui);
  }
  .page { max-width: 860px; margin: 0 auto; padding: 28px 24px 64px; }
  .topbar { border-bottom: 1px solid var(--line); padding-bottom: 18px; margin-bottom: 30px; }
  nav { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; font: 600 12px/1.4 var(--mono); letter-spacing: .04em; text-transform: uppercase; }
  nav a { color: var(--accent-deep); text-decoration: none; border-bottom: 1px solid transparent; }
  nav a:hover { color: var(--accent); border-bottom-color: var(--accent); }
  nav a:focus-visible { outline: 2px solid var(--accent); outline-offset: 3px; border-radius: 3px; }
  nav [aria-current="page"] { color: var(--ink); }
  nav .sep { color: var(--line-2); }
  .chips { display: flex; flex-wrap: wrap; gap: 7px; margin-top: 14px; }
  .chip { display: inline-flex; align-items: center; padding: 3px 9px; border: 1px solid var(--line); border-radius: 999px; color: var(--muted); font: 500 10.5px/1.4 var(--mono); letter-spacing: .02em; }
  .chip-draft { color: var(--warn); border-color: color-mix(in srgb, var(--warn) 45%, var(--line)); background: color-mix(in srgb, var(--warn) 8%, transparent); }
  .changes { margin: 12px 0 0; color: var(--muted); font-size: 12px; line-height: 1.55; }
  .changes strong { color: var(--ink-2); font-weight: 600; }
  h1 { margin: 0 0 18px; color: var(--ink); font: 600 30px/1.2 var(--display); letter-spacing: -.03em; }
  h2 { margin: 34px 0 12px; padding-top: 16px; border-top: 1px solid var(--line); color: var(--ink); font: 600 20px/1.3 var(--display); letter-spacing: -.02em; }
  h3 { margin: 24px 0 8px; color: var(--ink); font: 600 15px/1.4 var(--ui); }
  p { margin: 0 0 12px; }
  strong { color: var(--ink); font-weight: 600; }
  ul, ol { margin: 0 0 14px; padding-left: 22px; }
  li { margin: 4px 0; }
  code { padding: 1px 5px; border: 1px solid var(--line); border-radius: 4px; background: var(--surface-2); color: var(--ink); font: 500 .88em/1.4 var(--mono); }
  blockquote { margin: 16px 0 20px; padding: 12px 14px; border-left: 3px solid var(--mint-line); border-radius: 0 8px 8px 0; background: var(--mint); color: var(--ink-2); }
  blockquote p { margin: 0; }
  table { width: 100%; margin: 14px 0 20px; border-collapse: collapse; font-size: 13px; }
  th, td { padding: 8px 10px; border: 1px solid var(--line); text-align: left; vertical-align: top; }
  th { background: var(--surface-2); color: var(--ink); font-weight: 600; }
  hr { margin: 24px 0; border: 0; border-top: 1px solid var(--line); }
  a { color: var(--accent-deep); }
  footer { margin-top: 40px; padding-top: 16px; border-top: 1px solid var(--line); color: var(--muted); font: 500 10.5px/1.6 var(--mono); letter-spacing: .02em; }
  @media print {
    :root { color-scheme: light; }
    body { background: #fff; color: #1b211d; }
    .page { max-width: none; padding: 0; }
    h1, h2, h3, strong { color: #101613; }
    .chip, .changes, footer { color: #47524b; border-color: #cfd8d1; }
    code, th { background: #f2f5f2; border-color: #cfd8d1; }
    th, td { border-color: #cfd8d1; }
    nav { display: none; }
  }
</style>
</head>
<body>
<main class="page">
  <header class="topbar">
    <nav aria-label="Legal documents">${nav}</nav>
    <div class="chips">
      ${chips}
    </div>
    ${meta.changes ? `<p class="changes"><strong>Change history:</strong> ${inline(meta.changes)}</p>` : ""}
  </header>
  <article>
${rendered}
  </article>
  <footer>Local copy of <code>${escapeHtml(doc.source)}</code> from the Neelima repository. This page renders the existing document; it adds no legal terms.</footer>
</main>
</body>
</html>
`;
}

let failed = false;
mkdirSync(OUT_DIR, { recursive: true });

for (const doc of DOCUMENTS) {
  const sourcePath = join(ROOT, doc.source);
  if (!existsSync(sourcePath)) {
    console.error(`Missing legal source: ${doc.source}`);
    process.exit(1);
  }
  const html = renderDocument(doc, readFileSync(sourcePath, "utf8").replace(/\r\n/g, "\n"));
  const outputPath = join(OUT_DIR, doc.output);
  if (check) {
    const current = existsSync(outputPath) ? readFileSync(outputPath, "utf8") : "";
    if (current !== html) {
      console.error(`Out of date: ${doc.output}. Run npm run installer:legal.`);
      failed = true;
    }
  } else {
    writeFileSync(outputPath, html, "utf8");
    console.log(`wrote ${doc.output}`);
  }
}

if (failed) process.exit(1);
if (check) console.log("installer legal copies are current");
