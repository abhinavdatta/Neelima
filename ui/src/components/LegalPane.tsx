// Legal & Open Source settings pane: the bundled policies, the third-party
// services list, and a searchable licence inventory.
//
// All content is generated into the bundle (see scripts/generate-legal.mjs), so
// this pane never fetches anything. Documents render through ChatMarkdown,
// which produces elements rather than HTML and turns links into selectable
// text instead of navigable anchors.
import { useMemo, useState } from "preact/hooks";
import { ChatMarkdown } from "./ChatMarkdown";
import {
  LEGAL_PAGES,
  LEGAL_SUMMARY,
  filterLicencePackages,
  documentFor,
  isSelectedAlternative,
  licenceLabel,
  licenceOptions,
  licenceTextsFor,
  type LegalPageId,
} from "../legal/legal";
import { LICENCE_PACKAGES } from "../legal/licenses.generated";

const PAGE_SIZE = 60;

export function LegalSettings({
  page,
  onPageChange,
}: {
  page: LegalPageId;
  onPageChange: (page: LegalPageId) => void;
}) {
  const current = LEGAL_PAGES.find((entry) => entry.id === page) ?? LEGAL_PAGES[0];
  return (
    <section class="legal-settings">
      <div class="settings-page-head">
        <span class="settings-eyebrow">Compliance</span>
        <h3>Legal &amp; Open Source</h3>
        <p>{current.summary}</p>
      </div>
      <div class="settings-subtabs legal-subtabs" role="tablist" aria-label="Legal and open source sections">
        {LEGAL_PAGES.map((entry) => (
          <button
            key={entry.id}
            type="button"
            role="tab"
            aria-selected={page === entry.id}
            class={page === entry.id ? "active" : ""}
            onClick={() => onPageChange(entry.id)}
          >{entry.label}</button>
        ))}
      </div>
      {page === "licences" ? <LicenceInventory /> : <LegalDocumentPage page={page} />}
    </section>
  );
}

function LegalDocumentPage({ page }: { page: LegalPageId }) {
  const doc = documentFor(page);
  if (!doc) {
    return <p class="legal-empty" role="status">This document is missing from this build.</p>;
  }
  return (
    <article class="legal-document" aria-labelledby={`legal-doc-${doc.id}`}>
      <header class="legal-document-head">
        <h4 id={`legal-doc-${doc.id}`}>{doc.title}</h4>
        <div class="legal-doc-meta">
          <span class="legal-chip">Version {doc.version}</span>
          <span class={`legal-chip ${doc.status.startsWith("Draft") ? "legal-chip-draft" : ""}`}>{doc.status}</span>
          <span class="legal-chip">Effective: {doc.effective}</span>
          <span class="legal-chip">Updated {doc.updated}</span>
        </div>
        <p class="legal-doc-changes"><strong>Change history:</strong> {doc.changes}</p>
      </header>
      <div class="legal-document-body">
        <ChatMarkdown text={doc.body} />
      </div>
    </article>
  );
}

function LicenceInventory() {
  const [query, setQuery] = useState("");
  const [licence, setLicence] = useState("all");
  const [limit, setLimit] = useState(PAGE_SIZE);
  const [open, setOpen] = useState<Record<string, boolean>>({});

  const options = useMemo(() => licenceOptions(), []);
  const filtered = useMemo(
    () => filterLicencePackages(LICENCE_PACKAGES, { query, licence }),
    [query, licence],
  );
  const visible = filtered.slice(0, limit);

  const changeQuery = (value: string) => {
    setQuery(value);
    setLimit(PAGE_SIZE);
  };
  const changeLicence = (value: string) => {
    setLicence(value);
    setLimit(PAGE_SIZE);
  };

  return (
    <div class="legal-inventory">
      <p class="legal-inventory-summary">
        {LICENCE_PACKAGES.length} distributed packages ({LEGAL_SUMMARY.cargo} Rust,{" "}
        {LEGAL_SUMMARY.npm} npm). Development-only and build-only packages are not
        listed because they are not shipped. Full licence texts are bundled with
        the application.
      </p>
      <section class="legal-sources" aria-label="Screenshot engine sources">
        <h4>Screenshot engine sources</h4>
        <p class="legal-inventory-summary">
          The Study screenshot engine is Neelima's own code. Two open-source
          projects were studied as references:
        </p>
        <div class="legal-sources-list">
          <article class="legal-package">
            <div class="legal-package-head">
              <strong>simov/screenshot-capture</strong>
              <span class="legal-chip">MIT</span>
              <span class="legal-chip">adapted ideas</span>
            </div>
            <p class="legal-package-meta">
              Canvas crop scaled by device pixel ratio, binary clipboard image
              writes and PNG/JPG export techniques were adapted for the
              screenshot engine.
            </p>
            <p class="legal-package-meta legal-repo">https://github.com/simov/screenshot-capture</p>
          </article>
          <article class="legal-package">
            <div class="legal-package-head">
              <strong>Flameshot</strong>
              <span class="legal-chip">GPL-3.0-or-later</span>
              <span class="legal-chip">reference only</span>
            </div>
            <p class="legal-package-meta">
              Studied as a design reference for region selection, annotation
              tools and the toolbar. No code is copied, adapted or bundled.
            </p>
            <p class="legal-package-meta legal-repo">https://github.com/flameshot-org/flameshot</p>
          </article>
        </div>
      </section>
      <div class="legal-inventory-controls">
        <input
          type="search"
          class="grow"
          aria-label="Search licenses"
          placeholder="Search package, version or licence"
          value={query}
          onInput={(event: any) => changeQuery(event.currentTarget.value)}
        />
        <select
          aria-label="Filter by licence"
          value={licence}
          onChange={(event: any) => changeLicence(event.currentTarget.value)}
        >
          <option value="all">All licences</option>
          {options.map((id) => <option key={id} value={id}>{id}</option>)}
        </select>
      </div>
      <p class="legal-inventory-count" role="status">
        Showing {visible.length} of {filtered.length} matching packages
        {query || licence !== "all" ? ` (${LICENCE_PACKAGES.length} total)` : ""}
      </p>
      {filtered.length === 0 ? (
        <p class="legal-empty" role="status">
          {query.trim()
            ? `No packages match "${query.trim()}"${licence !== "all" ? ` with licence ${licence}` : ""}.`
            : "No packages match this licence filter."}
        </p>
      ) : (
        <div class="legal-package-list">
          {visible.map((pkg) => {
            const key = `${pkg.ecosystem}:${pkg.name}@${pkg.version}`;
            const texts = licenceTextsFor(pkg);
            const isOpen = Boolean(open[key]);
            return (
              <article class="legal-package" key={key}>
                <div class="legal-package-head">
                  <strong>{pkg.name}</strong>
                  <span class="legal-chip">{pkg.version || "unknown version"}</span>
                  <span class="legal-chip">{pkg.ecosystem === "cargo" ? "Rust" : "npm"}</span>
                  <span class="legal-chip legal-chip-licence">{licenceLabel(pkg)}</span>
                </div>
                {isSelectedAlternative(pkg) ? (
                  <p class="legal-package-meta">Declared expression: <code>{pkg.licence}</code></p>
                ) : null}
                {pkg.copyright ? <p class="legal-package-meta">{pkg.copyright}</p> : null}
                {!pkg.copyright && pkg.author ? <p class="legal-package-meta">{pkg.author}</p> : null}
                {pkg.repository ? <p class="legal-package-meta legal-repo">{pkg.repository}</p> : null}
                {pkg.notes.map((note) => <p class="legal-note" key={note}>{note}</p>)}
                {texts.length > 0 ? (
                  <>
                    <button
                      type="button"
                      class="ghost legal-text-toggle"
                      aria-expanded={isOpen}
                      onClick={() => setOpen((current) => ({ ...current, [key]: !current[key] }))}
                    >{isOpen ? "Hide licence text" : "View licence text"}</button>
                    {isOpen ? (
                      <div class="legal-licence-texts">
                        {texts.map((text) => (
                          <div key={text.id}>
                            <h5>{text.title}</h5>
                            <pre class="legal-licence-text">{text.text}</pre>
                          </div>
                        ))}
                      </div>
                    ) : null}
                  </>
                ) : (
                  <p class="legal-note">No bundled licence text; review this package before redistribution.</p>
                )}
              </article>
            );
          })}
        </div>
      )}
      {filtered.length > visible.length ? (
        <button
          type="button"
          class="ghost legal-show-more"
          onClick={() => setLimit((current) => current + PAGE_SIZE)}
        >Show {Math.min(PAGE_SIZE, filtered.length - visible.length)} more</button>
      ) : null}
    </div>
  );
}

export default LegalSettings;
