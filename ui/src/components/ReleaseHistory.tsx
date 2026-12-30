/** Release History — the presentation layer for CHANGELOG.md.
 *
 *  CHANGELOG.md stays the authoritative historical record; this view renders
 *  the generated, verbatim representation (`ui/src/changelog/releases.generated.ts`).
 *  Rules it enforces:
 *  - every historical release is listed, in the file's original order, with
 *    its original bullets — nothing merged, renamed, summarized or dropped;
 *  - planned (Upcoming) releases and development snapshots are clearly marked
 *    as not released; the About page's official version is never changed;
 *  - search covers version, title, date and note text;
 *  - entries expand and collapse individually;
 *  - the body is organised into sections (`### ` sub-headings), nested bullet
 *    lists and readable paragraphs with lightweight inline formatting.
 */
import { useMemo, useState } from "preact/hooks";
import type { ComponentChildren } from "preact";
import {
  CHANGELOG_PREAMBLE,
  CHANGELOG_RELEASES,
  CHANGELOG_SECTION_NOTES,
  type ChangelogRelease,
} from "../changelog/releases.generated";
import { Icon } from "./Icon";

const RELEASE_BODY_MAX_LINES = 20_000;

function normalizeQuery(value: string): string {
  return value.toLowerCase().trim();
}

function releaseMatches(release: ChangelogRelease, query: string): boolean {
  if (!query) return true;
  if (release.heading.toLowerCase().includes(query)) return true;
  if (release.title.toLowerCase().includes(query)) return true;
  if (release.version.toLowerCase().includes(query)) return query.replace(/^v/, "") === release.version.toLowerCase().replace(/^v/, "");
  if (release.dateText.toLowerCase().includes(query)) return true;
  return release.lines.some((line) => line.toLowerCase().includes(query));
}

function badgeFor(release: ChangelogRelease, currentVersion: string): { label: string; tone: "current" | "released" | "planned" | "development" } {
  if (release.kind === "planned") return { label: "Planned — not yet released", tone: "planned" };
  if (release.kind === "development") return { label: "Development snapshot — unreleased", tone: "development" };
  if (`v${currentVersion}` === release.version || release.version === currentVersion) {
    return { label: "Current build", tone: "current" };
  }
  return { label: "Released", tone: "released" };
}

/** Lightweight inline formatting: `code`, **bold** and *italic*. Text is
 *  rendered as VNodes (never as raw HTML), so the changelog stays safe. */
function inlineParts(text: string): ComponentChildren[] {
  const pieces = text.split(/(\*\*[^*]+\*\*|`[^`]+`|\*[^*\s][^*]*\*)/g);
  return pieces.map((piece, index) => {
    if (piece.startsWith("**") && piece.endsWith("**") && piece.length > 4) {
      return <strong key={index}>{piece.slice(2, -2)}</strong>;
    }
    if (piece.startsWith("`") && piece.endsWith("`") && piece.length > 2) {
      return <code class="release-code" key={index}>{piece.slice(1, -1)}</code>;
    }
    if (piece.startsWith("*") && piece.endsWith("*") && piece.length > 2) {
      return <em key={index}>{piece.slice(1, -1)}</em>;
    }
    return piece;
  });
}

type BodyBlock =
  | { kind: "paragraph"; text: string }
  | { kind: "note"; text: string }
  | { kind: "bullet"; depth: number; text: string };

/** Parse the verbatim lines into readable blocks: `### ` starts a named
 *  section, `- ` bullets keep their nesting depth, indented continuation
 *  lines stay with their bullet, `> ` lines become notes. Nothing is lost. */
function parseBody(lines: string[]): BodyBlock[] {
  const blocks: BodyBlock[] = [];
  let guarded = 0;
  for (const raw of lines) {
    if (guarded++ > RELEASE_BODY_MAX_LINES) break;
    const line = raw.replace(/\t/g, "  ").trimEnd();
    const trimmed = line.trim();
    if (!trimmed) continue;
    if (trimmed.startsWith("### ")) {
      blocks.push({ kind: "paragraph", text: `##SECTION##${trimmed.slice(4)}` });
      continue;
    }
    if (trimmed.startsWith("> ")) {
      blocks.push({ kind: "note", text: trimmed.slice(2) });
      continue;
    }
    if (trimmed.startsWith("- ") || trimmed.startsWith("* ")) {
      const indent = line.length - line.trimStart().length;
      const depth = Math.min(3, Math.floor(indent / 2));
      blocks.push({ kind: "bullet", depth, text: trimmed.slice(2) });
      continue;
    }
    // Continuation of an indented bullet (not a new bullet or heading).
    if (/^\s{2,}/.test(line) && blocks.length) {
      const last = blocks[blocks.length - 1];
      if (last.kind === "bullet") {
        last.text = `${last.text} ${trimmed}`;
        continue;
      }
    }
    blocks.push({ kind: "paragraph", text: trimmed });
  }
  return blocks;
}

/** Render the entry's verbatim body lines, grouped into named sections. */
function ReleaseBody({ release }: { release: ChangelogRelease }) {
  const blocks = useMemo(() => parseBody(release.lines), [release]);
  const sections: Array<{ title: string | null; blocks: BodyBlock[] }> = [{ title: null, blocks: [] }];
  for (const block of blocks) {
    if (block.kind === "paragraph" && block.text.startsWith("##SECTION##")) {
      sections.push({ title: block.text.slice("##SECTION##".length), blocks: [] });
    } else {
      sections[sections.length - 1].blocks.push(block);
    }
  }
  return <div class="release-body">
    {sections.map((section, sectionIndex) => (
      <section class="release-section" key={`sec-${sectionIndex}`}>
        {section.title ? <h4 class="release-subhead">{section.title}</h4> : null}
        {renderBlocks(section.blocks)}
      </section>
    ))}
  </div>;
}

function renderBlocks(blocks: BodyBlock[]): ComponentChildren {
  const out: ComponentChildren[] = [];
  let bullets: BodyBlock[] = [];
  const flush = () => {
    if (!bullets.length) return;
    out.push(
      <ul class="release-bullets" key={`ul-${out.length}`}>
        {bullets.map((bullet, index) => (
          <li class={`release-bullet depth-${bullet.kind === "bullet" ? bullet.depth : 0}`} key={index}>{inlineParts(bullet.text)}</li>
        ))}
      </ul>,
    );
    bullets = [];
  };
  for (const block of blocks) {
    if (block.kind === "bullet") {
      bullets.push(block);
      continue;
    }
    flush();
    if (block.kind === "note") {
      out.push(<p class="release-note" key={`n-${out.length}`}>{inlineParts(block.text)}</p>);
    } else {
      out.push(<p class="release-line" key={`p-${out.length}`}>{inlineParts(block.text)}</p>);
    }
  }
  flush();
  return out;
}

export function ReleaseHistory({ appVersion }: { appVersion: string }) {
  const [query, setQuery] = useState("");
  const normalized = normalizeQuery(query);
  const matches = useMemo(
    () => CHANGELOG_RELEASES.filter((release) => releaseMatches(release, normalized)),
    [normalized],
  );
  // Controlled expand/collapse so search results can open automatically
  // without fighting the user's own toggles. Defaults: the current build, the
  // development snapshot and everything while searching.
  const [openIds, setOpenIds] = useState<Set<string>>(() => {
    const initial = new Set<string>();
    for (const release of CHANGELOG_RELEASES) {
      if (release.kind === "development") initial.add(release.heading);
      if (`v${appVersion}` === release.version && release.kind === "released") initial.add(release.heading);
    }
    return initial;
  });
  const isOpen = (release: ChangelogRelease): boolean => {
    if (normalized) return true;
    return openIds.has(release.heading);
  };
  const toggle = (release: ChangelogRelease, open: boolean) => {
    setOpenIds((current) => {
      const next = new Set(current);
      if (open) next.add(release.heading);
      else next.delete(release.heading);
      return next;
    });
  };

  return (
    <div class="about-changelog" role="region" aria-label="Release history">
      <p class="release-preamble">{CHANGELOG_PREAMBLE.filter((line) => line.trim()).join(" ")}</p>
      <div class="release-controls">
        <input
          type="search"
          class="release-search grow"
          aria-label="Search release history"
          placeholder="Search version or release-note text"
          value={query}
          onInput={(event) => setQuery((event.target as HTMLInputElement).value)}
        />
        <span class="release-count" role="status">
          {normalized
            ? `${matches.length} of ${CHANGELOG_RELEASES.length} releases match`
            : `${CHANGELOG_RELEASES.length} releases · official version ${appVersion}`}
        </span>
      </div>
      <div class="release-list">
        {matches.length === 0 ? (
          <div class="release-empty" role="note">No releases match "{query}". The full history stays intact — clear the search to see it again.</div>
        ) : (
          matches.map((release) => {
            const badge = badgeFor(release, appVersion);
            const open = isOpen(release);
            return (
              <details
                key={release.heading}
                class={`release-entry tone-${badge.tone}${open ? " is-open" : ""}`}
                open={open}
                onToggle={(event) => {
                  // Only sync real user interactions (the event also fires for
                  // programmatic attribute changes — ignore those).
                  const target = event.target as HTMLDetailsElement;
                  if (target.open !== open) toggle(release, target.open);
                }}
              >
                <summary class="release-row">
                  <span class="release-chevron" aria-hidden="true"><Icon name="chevron" size={14} /></span>
                  <span class="release-id">
                    <b>{release.version}{release.kind === "planned" ? " (planned)" : release.kind === "development" ? " (dev)" : ""} · {release.title.replace(`${release.version} — `, "").replace(`${release.version} `, "")}</b>
                    <span class={`release-tag tone-${badge.tone}`}>{badge.label}</span>
                  </span>
                  {release.dateText ? <time>{release.dateText}</time> : null}
                </summary>
                <ReleaseBody release={release} />
              </details>
            );
          })
        )}
      </div>
      {CHANGELOG_SECTION_NOTES.length ? (
        <div class="release-policy">
          {CHANGELOG_SECTION_NOTES.map((note, index) => <p key={index}>{note.replace(/^\*\*Release policy:\*\*\s*/, "").replace(/^\*\*/, "").replace(/\*\*$/, "")}</p>)}
        </div>
      ) : null}
    </div>
  );
}
