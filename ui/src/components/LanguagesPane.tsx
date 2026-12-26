// About Neelima -> Languages (localization Phases 1-7).
//
// One home for everything language:
// - application language picker (bundled locales, instant apply),
// - installed languages (bundled + .nelanguage packs installed through the
//   Rust-side atomic installer; Apply / Remove),
// - language pack import with the real install flow,
// - AI response-language modes,
// - the translation engine (moved here from its own Settings tab in the
//   translate-tab remake; same settings, same Rust contract),
// - a translate tool on top of that engine,
// - the Phase 7 translation editor (drafts, suggestions, export as
//   .nelanguage).
//
// Presentation (2026-12-25 redesign): the page mirrors Data Controls — one
// screen = one job. A `dc-nav` section tablist (the same component pattern
// as DataControlsPane) splits the former single long scroll into six
// sub-sections: Application language, Language packs, AI response language,
// Translation (engine), Translate text and the Translation editor. Each
// section renders inside `dc-card` blocks with `dc-card-title` headers, so
// the hierarchy stays page head -> section nav -> one card per job and no
// nested page-level headings repeat inside the pane.
//
// Persistence goes through the existing settings command (cmd.settingsSet)
// exactly like the other settings panes; drafts live in localStorage and
// never overwrite a bundled table until the user exports a pack.
import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import { cmd, listen } from "../tauri";
import { setState, toast, useStore } from "../store";
import { useLocale } from "../i18n/react";
import {
  BUNDLED_LOCALES, bundledLocale, clearDraftPreview, completeness, dirFor, formatNumber,
  getLocale, installedTags, isRtl, normalizeTag, registerInstalledTable, setDraftPreview,
  setLocale, syncLocaleFromSettings, tableForLocale, t, tPlural, unregisterInstalledTable,
} from "../i18n";
import { BUNDLED_TABLES, type LocaleTable } from "../i18n/locales";
import { CATALOG, CATALOG_KEYS, ENGLISH, type CatalogKey } from "../i18n/catalog";
import {
  LANGUAGE_PACK_MAX_TOTAL_BYTES,
  type LanguagePackManifest,
} from "../i18n/languagePack";
import {
  TRANSLATION_ROUTING_MODES, cloudRoutingSelected, normalizeTranslationSettings,
} from "../i18n/translationSettings";
import { ConfirmDialog } from "./ui";
import { Icon, type IconName } from "./Icon";

type ResponseMode = "match_message" | "application_language" | "preferred";
type TranslationDisplay = "original" | "translated" | "both";

const DEFAULT_AI_LANGUAGE = {
  response_mode: "match_message" as ResponseMode,
  preferred_response_language: "en-US",
  translate_incoming_prompts: false,
  translate_outgoing_responses: false,
  preserve_original_response: true,
  translation_display: "original" as TranslationDisplay,
};

interface PackReport {
  ok: boolean;
  errors: string[];
  manifest?: LanguagePackManifest;
  compatible?: boolean;
  reason?: string;
}

interface InstalledPackInfo {
  id: string;
  name: string;
  author: string;
  locale: string;
  pack_version: string;
  description?: string;
  min_neelima_version?: string;
}

/** Routing mode id -> catalog keys (the TRANSLATION_ROUTING_MODES module
 * keeps its frozen shape; presentation lives here, localized). */
const ROUTE_KEY: Record<string, { label: CatalogKey; hint: CatalogKey }> = {
  local_only: { label: "translation.route.local_only", hint: "translation.route.local_only.hint" },
  cloud_only: { label: "translation.route.cloud_only", hint: "translation.route.cloud_only.hint" },
  local_first: { label: "translation.route.local_first", hint: "translation.route.local_first.hint" },
  cloud_first: { label: "translation.route.cloud_first", hint: "translation.route.cloud_first.hint" },
  manual: { label: "translation.route.manual", hint: "translation.route.manual.hint" },
};

/** Sub-sections of the Languages page, rendered as the `dc-nav` tablist —
 *  the same pattern as DataControlsPane. Labels reuse the existing localized
 *  section headings, so no new catalog keys are needed and every language
 *  pack keeps its completeness stats intact. */
type LangSection = "app" | "packs" | "ai" | "engine" | "translate" | "editor";

function groupHead(title: string, hint: string) {
  return (
    <div class="settings-group-head">
      <h4>{title}</h4>
      {hint ? <span class="dim">{hint}</span> : null}
    </div>
  );
}

function limitLabel(): string {
  const mb = LANGUAGE_PACK_MAX_TOTAL_BYTES / (1024 * 1024);
  return `${mb} MB`;
}

function newRequestId(): string {
  return `tr-${Date.now().toString(36)}-${Math.random().toString(16).slice(2, 10)}`;
}

function draftKey(tag: string): string {
  return `neelima.langdrafts.${tag}`;
}

function loadDrafts(tag: string): Record<string, string> {
  try {
    const raw = globalThis.localStorage?.getItem(draftKey(tag));
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function saveDrafts(tag: string, drafts: Record<string, string>): void {
  try {
    const clean: Record<string, string> = {};
    for (const [k, v] of Object.entries(drafts)) {
      if (typeof v === "string" && k in CATALOG) clean[k] = v;
    }
    globalThis.localStorage?.setItem(draftKey(tag), JSON.stringify(clean));
  } catch {
    // Storage may be unavailable; drafts stay in memory for the session.
  }
}

export function LanguagesPane({ appVersion }: { appVersion: string }) {
  const s = useStore();
  useLocale(); // re-render on locale switches
  const [query, setQuery] = useState("");
  const [expanded, setExpanded] = useState<string | null>(null);
  const [packReport, setPackReport] = useState<PackReport | null>(null);
  const [installedPack, setInstalledPack] = useState<LanguagePackManifest | null>(null);
  const [packs, setPacks] = useState<InstalledPackInfo[]>([]);
  const [busy, setBusy] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState<InstalledPackInfo | null>(null);
  const [section, setSection] = useState<LangSection>("app");
  const fileInput = useRef<HTMLInputElement | null>(null);

  const settings = s.settings;
  const currentTag = getLocale();
  const aiLanguage = { ...DEFAULT_AI_LANGUAGE, ...(settings?.ai_language ?? {}) };
  const activeIsRtl = isRtl();

  // Installed packs: list from the Rust installer + load translation tables
  // into the engine so pack locales become selectable and applicable. Also
  // drains OS-forwarded installs (double-click / Open With) and listens for
  // new ones arriving while this page is open.
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const pending = await cmd.languagePackPending();
        if (alive && pending && pending.length > 0) {
          const last = pending[pending.length - 1];
          if (last.ok && last.manifest) {
            setPackReport({ ok: true, errors: [], manifest: last.manifest, compatible: true, reason: "" });
            toast("success", t("languages.packs.installed", { name: last.manifest.name }));
          } else {
            setPackReport({ ok: false, errors: [last.error ?? String(last.path)] });
          }
        }
      } catch {
        // Pre-2.11.0 backends have no pack commands; bundled-only UI applies.
      }
      try {
        const list = (await cmd.languagePacksList()) ?? [];
        if (!alive) return;
        setPacks(list);
        for (const pack of list) {
          try {
            const table = await cmd.languagePackRead(pack.locale);
            if (alive && table && typeof table === "object") {
              registerInstalledTable(pack.locale, table as LocaleTable);
            }
          } catch {
            // A pack whose translations cannot be read still shows in the
            // list; applying it falls back to English per key.
          }
        }
      } catch {
        // Pre-2.11.0 backends have no pack commands; bundled-only UI applies.
      }
    })();
    const offInstalled = listen("nelanguage-installed", (event: unknown) => {
      if (!alive) return;
      const payload = (event as { payload?: { ok?: boolean; manifest?: LanguagePackManifest; error?: string } }).payload;
      if (!payload) return;
      if (payload.ok && payload.manifest) {
        setPackReport({ ok: true, errors: [], manifest: payload.manifest, compatible: true, reason: "" });
      } else {
        setPackReport({ ok: false, errors: [payload.error ?? ""] });
      }
      void refreshPacks();
    });
    return () => {
      alive = false;
      void offInstalled.then((off) => off());
    };
  }, []);

  const refreshPacks = async () => {
    try {
      const list = (await cmd.languagePacksList()) ?? [];
      setPacks(list);
    } catch {
      setPacks([]);
    }
  };

  const settings_ = settings;
  const matches = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const pool = [
      ...BUNDLED_LOCALES.map((locale) => ({ tag: locale.tag, name: locale.name, nativeName: locale.nativeName })),
      ...installedTags().map((tag) => ({ tag, name: tag, nativeName: tag })),
    ];
    if (!needle) return pool;
    return pool.filter((locale) =>
      [locale.name, locale.nativeName, locale.tag].some((field) => field.toLowerCase().includes(needle))
    );
  }, [query, installedPack, packs.length]);

  const save = async (patch: Record<string, unknown>, nextLocale?: string) => {
    setBusy(true);
    try {
      const base = (await cmd.settingsGet()) ?? settings_;
      const saved = await cmd.settingsSet({ ...base, ...patch } as typeof base);
      setState({ settings: saved });
      if (nextLocale) syncLocaleFromSettings(nextLocale);
      toast("success", t("common.saved"));
    } catch (error) {
      toast("error", t("common.error", { error: String(error) }));
    } finally {
      setBusy(false);
    }
  };

  const applyLocale = (tag: string) => {
    if (tag === currentTag) return;
    void save({ language: tag }, tag);
  };

  const saveAiLanguage = (patch: Partial<typeof aiLanguage>) => {
    void save({ ai_language: { ...aiLanguage, ...patch } });
  };

  const exportLocale = (tag: string) => {
    const locale = bundledLocale(tag);
    if (!locale) return;
    const table: LocaleTable = BUNDLED_TABLES[tag] ?? {};
    const payload = {
      format: 1,
      kind: "neelima-locale-export",
      locale: tag,
      exportedFromVersion: appVersion,
      strings: Object.fromEntries(CATALOG_KEYS.map((key: CatalogKey) => [key, ENGLISH[key]])),
      translations: table,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `${tag}.nelanguage.json`;
    anchor.click();
    URL.revokeObjectURL(url);
    toast("success", t("common.saved"));
  };

  const onImportFile = async (event: Event) => {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = "";
    if (!file) return;
    if (file.size > LANGUAGE_PACK_MAX_TOTAL_BYTES) {
      setPackReport({ ok: false, errors: [t("languages.pack.too.large", { limit: limitLabel() })] });
      return;
    }
    setBusy(true);
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const manifest = await cmd.languagePackInstall(Array.from(bytes), file.name);
      setPackReport({
        ok: true,
        errors: [],
        manifest,
        compatible: true,
        reason: "",
      });
      setInstalledPack(manifest);
      try {
        const table = await cmd.languagePackRead(manifest.locale);
        if (table && typeof table === "object") registerInstalledTable(manifest.locale, table as LocaleTable);
      } catch {
        // Table load is best-effort; the pack list still refreshes below.
      }
      await refreshPacks();
      toast("success", t("languages.packs.installed", { name: manifest.name }));
    } catch (error) {
      setPackReport({ ok: false, errors: [t("languages.packs.installFailed", { error: String(error) })] });
    } finally {
      setBusy(false);
    }
  };

  const removePack = async (pack: InstalledPackInfo) => {
    setBusy(true);
    try {
      await cmd.languagePackRemove(pack.id);
      unregisterInstalledTable(pack.locale);
      await refreshPacks();
      toast("success", t("languages.pack.removed", { name: pack.name }));
    } catch (error) {
      toast("error", t("common.error", { error: String(error) }));
    } finally {
      setBusy(false);
      setConfirmRemove(null);
    }
  };



  const localeName = (tag: string) => bundledLocale(tag)?.nativeName ?? tag;

  // Sub-section tabs for the dc-nav below. Labels come from the existing
  // localized section headings, so they follow locale switches and no new
  // catalog keys are introduced. Same interaction pattern as DataControlsPane.
  const langSections: { id: LangSection; label: string; icon: IconName }[] = [
    { id: "app", label: t("languages.application.title"), icon: "text" },
    { id: "packs", label: t("languages.packs.title"), icon: "folder" },
    { id: "ai", label: t("ai.language.title"), icon: "spark" },
    { id: "engine", label: t("translation.title"), icon: "settings" },
    { id: "translate", label: t("translate.title"), icon: "arrow" },
    { id: "editor", label: t("langedit.title"), icon: "pen" },
  ];

  return (
    // data-controls carries the shared table/badge/input styling; the
    // languages-settings class adds everything specific to this page.
    <section class="data-controls languages-settings" dir={activeIsRtl ? "rtl" : "ltr"} aria-label={t("languages.title")}>
      <div class="settings-page-head">
        <span class="settings-eyebrow">{t("languages.eyebrow")}</span>
        <h3>{t("languages.title")}</h3>
        <p>{t("languages.subtitle")}</p>
      </div>

      {/* ------------------------------- section nav — same dc-nav pattern as
                                           Data Controls (one screen = one job) */}
      <div class="dc-nav" role="tablist" aria-label={t("languages.title")}>
        {langSections.map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={section === item.id}
            class={section === item.id ? "active" : ""}
            onClick={() => setSection(item.id)}
          ><Icon name={item.icon} size={14} /><span>{item.label}</span></button>
        ))}
      </div>

      {/* ------------------------------------------------ application language */}
      {section === "app" ? (
      <div class="dc-card">
        <div class="dc-card-title"><h5>{t("languages.application.title")}</h5><p>{t("languages.application.hint")}</p></div>
        <input
          class="dc-input lang-search"
          type="search"
          placeholder={t("languages.search.placeholder")}
          aria-label={t("languages.search.placeholder")}
          value={query}
          onInput={(event) => setQuery((event.target as HTMLInputElement).value)}
        />
        <div class="lang-list" role="listbox" aria-label={t("languages.application.title")}>
          {matches.length === 0 ? <p class="dc-muted">{t("languages.list.empty")}</p> : matches.map((locale) => {
            const stats = completeness(locale.tag);
            const isCurrent = locale.tag === currentTag;
            return (
              <div class={`lang-row${isCurrent ? " current" : ""}`} key={locale.tag} role="option" aria-selected={isCurrent}>
                <div class="lang-id">
                  <strong>{locale.nativeName}</strong>
                  <span class="lang-sub">{locale.name} · {locale.tag}</span>
                </div>
                <span class="lang-meta">
                  {dirFor(locale.tag) === "rtl" ? <span class="lang-badge">{t("languages.rtl")}</span> : null}
                  {locale.tag === "en-US" ? <span class="lang-badge">{t("languages.fallback")}</span> : null}
                  {installedTags().includes(locale.tag) ? <span class="lang-badge">{t("languages.badge.pack")}</span> : null}
                  {isCurrent ? <span class="lang-badge current">{t("languages.current")}</span> : null}
                  <span class="lang-completeness">{t("languages.completeness")} {formatNumber(stats.percent)}%</span>
                </span>
                <button
                  type="button"
                  class="btn-yes lang-apply"
                  disabled={busy || isCurrent}
                  onClick={() => applyLocale(locale.tag)}
                >
                  {isCurrent ? t("common.applied") : t("common.apply")}
                </button>
              </div>
            );
          })}
        </div>
      </div>
      ) : null}

      {/* -------------------------------------------------- installed languages */}
      {section === "packs" ? (
      <>
      <div class="dc-card">
        <div class="dc-card-title"><h5>{t("languages.installed.title")}</h5><p>{packs.length ? t("languages.installed.hint2") : t("languages.installed.hint")}</p></div>
        <table class="dc-table lang-table">
          <thead>
            <tr>
              <th scope="col">{t("common.name")}</th>
              <th scope="col">{t("languages.details.locale")}</th>
              <th scope="col">{t("languages.completeness")}</th>
              <th scope="col">{t("languages.source")}</th>
              <th scope="col"><span class="visually-hidden">{t("common.actions")}</span></th>
            </tr>
          </thead>
          <tbody>
            {BUNDLED_LOCALES.map((locale) => {
              const stats = completeness(locale.tag);
              const open = expanded === locale.tag;
              return (
                <tr key={locale.tag} class={open ? "lang-open" : undefined}>
                  <td>
                    <strong>{locale.nativeName}</strong>
                    <span class="lang-sub"> {locale.name}</span>
                  </td>
                  <td><code>{locale.tag}</code></td>
                  <td>{formatNumber(stats.percent)}% · {tPlural("languages.strings.count", stats.translated)}</td>
                  <td><span class="dc-badge">{t("languages.badge.bundled")}</span></td>
                  <td class="dc-actions">
                    <button type="button" class="btn-quiet" aria-expanded={open} onClick={() => setExpanded(open ? null : locale.tag)}>
                      {t("languages.actions.details")}
                    </button>
                    <button type="button" class="btn-quiet" onClick={() => exportLocale(locale.tag)}>
                      {t("languages.actions.export")}
                    </button>
                    <button type="button" class="btn-quiet" disabled={locale.tag === currentTag} onClick={() => applyLocale(locale.tag)}>
                      {locale.tag === currentTag ? t("common.applied") : t("common.apply")}
                    </button>
                  </td>
                </tr>
              );
            })}
            {packs.map((pack) => {
              const stats = completeness(pack.locale);
              return (
                <tr key={pack.id}>
                  <td>
                    <strong>{localeName(pack.locale)}</strong>
                    <span class="lang-sub"> {pack.name}</span>
                  </td>
                  <td><code>{pack.locale}</code></td>
                  <td>{formatNumber(stats.percent)}% · {tPlural("languages.strings.count", stats.translated)}</td>
                  <td><span class="dc-badge">{t("languages.badge.pack")}</span></td>
                  <td class="dc-actions">
                    <button type="button" class="btn-quiet" disabled={pack.locale === currentTag} onClick={() => applyLocale(pack.locale)}>
                      {pack.locale === currentTag ? t("common.applied") : t("common.apply")}
                    </button>
                    <button type="button" class="btn-quiet" onClick={() => setConfirmRemove(pack)}>
                      {t("common.remove")}
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {expanded && bundledLocale(expanded) ? (
          <div class="lang-details">
            {(() => {
              const locale = bundledLocale(expanded)!;
              const stats = completeness(locale.tag);
              return (
                <>
                  <p><b>{t("languages.details.native")}:</b> {locale.nativeName}</p>
                  <p><b>{t("languages.details.locale")}:</b> {locale.tag}</p>
                  <p><b>{t("languages.details.completeness")}:</b> {formatNumber(stats.percent)}% · {tPlural("languages.strings.count", stats.translated)}</p>
                  <p><b>{t("languages.details.source")}:</b> {t("languages.source.bundled")}</p>
                  <p><b>{t("languages.details.direction")}:</b> {dirFor(locale.tag) === "rtl" ? t("languages.rtl") : "LTR"}</p>
                  <p class="dc-muted">{t("languages.remove.bundled")}</p>
                </>
              );
            })()}
          </div>
        ) : null}
      </div>

      <div class="dc-card">
        <div class="dc-card-title"><h5>{t("languages.packs.title")}</h5><p>{t("languages.packs.import.hint")}</p></div>
        <div class="lang-pack-actions">
          <input
            ref={fileInput}
            type="file"
            accept=".nelanguage,.json,application/json"
            class="visually-hidden"
            aria-hidden="true"
            tabIndex={-1}
            onChange={(event) => void onImportFile(event)}
          />
          <button type="button" class="btn-yes" disabled={busy} onClick={() => fileInput.current?.click()}>
            {busy ? t("languages.packs.importing") : t("languages.packs.import")}
          </button>
        </div>
        {packReport ? (
          <div class={`lang-pack-report ${packReport.ok ? "ok" : "err"}`} role="status">
            {packReport.ok && packReport.manifest ? (
              <>
                <p><b>{t("languages.pack.valid")}</b></p>
                <p><b>{t("common.name")}:</b> {packReport.manifest.name}</p>
                <p><b>{t("languages.pack.author")}:</b> {packReport.manifest.author}</p>
                <p><b>{t("languages.pack.locale")}:</b> {packReport.manifest.locale}</p>
                <p><b>{t("languages.pack.version")}:</b> {packReport.manifest.packVersion}</p>
                <p><b>{t("languages.pack.format")}:</b> {formatNumber(packReport.manifest.translationFormatVersion)}</p>
                <p><b>{t("languages.pack.min")}:</b> {packReport.manifest.minNeelimaVersion}</p>
                {packReport.manifest.description ? <p><b>{t("languages.pack.description")}:</b> {packReport.manifest.description}</p> : null}
                <div class="btn-row">
                  <button type="button" class="btn-yes" onClick={() => { applyLocale(packReport.manifest!.locale); }}>
                    {t("languages.packs.applyNow")}
                  </button>
                  <button type="button" class="btn-quiet" onClick={() => setPackReport(null)}>
                    {t("languages.packs.later")}
                  </button>
                </div>
              </>
            ) : (
              <>
                <p><b>{t("languages.pack.invalid")}</b></p>
                {packReport.errors.map((line) => <p key={line}>{line}</p>)}
              </>
            )}
          </div>
        ) : null}
      </div>
      </>
      ) : null}

      {/* --------------------------------------------- AI response language */}
      {section === "ai" ? (
      <div class="dc-card">
        <div class="dc-card-title"><h5>{t("ai.language.title")}</h5><p>{t("ai.language.hint")}</p></div>
        <div class="lang-modes" role="radiogroup" aria-label={t("ai.language.title")}>
          {([
            { id: "match_message", label: t("ai.language.mode.match"), hint: t("ai.language.mode.match.hint") },
            { id: "application_language", label: t("ai.language.mode.app"), hint: t("ai.language.mode.app.hint") },
            { id: "preferred", label: t("ai.language.mode.preferred"), hint: t("ai.language.mode.preferred.hint") },
          ] as const).map((mode) => (
            <label class="lang-mode" key={mode.id}>
              <input
                type="radio"
                name="ai-response-language"
                checked={aiLanguage.response_mode === mode.id}
                onChange={() => saveAiLanguage({ response_mode: mode.id })}
              />
              <span>
                <b>{mode.label}</b>
                <small>{mode.hint}</small>
              </span>
            </label>
          ))}
        </div>
        {aiLanguage.response_mode === "preferred" ? (
          <div class="field-row">
            <label for="lang-preferred">{t("ai.language.preferred.label")}</label>
            <select
              id="lang-preferred"
              class="dc-input"
              value={aiLanguage.preferred_response_language}
              onChange={(event) => saveAiLanguage({ preferred_response_language: (event.target as HTMLSelectElement).value })}
            >
              {BUNDLED_LOCALES.map((locale) => (
                <option value={locale.tag} key={locale.tag}>{locale.nativeName} ({locale.tag})</option>
              ))}
            </select>
          </div>
        ) : null}
        <label class="dc-check lang-check">
          <input
            type="checkbox"
            checked={aiLanguage.translate_incoming_prompts}
            onChange={(event) => saveAiLanguage({ translate_incoming_prompts: (event.target as HTMLInputElement).checked })}
          />
          {t("ai.language.translate.in")}
        </label>
        <label class="dc-check lang-check">
          <input
            type="checkbox"
            checked={aiLanguage.translate_outgoing_responses}
            onChange={(event) => saveAiLanguage({ translate_outgoing_responses: (event.target as HTMLInputElement).checked })}
          />
          {t("ai.language.translate.out")}
        </label>
        <label class="dc-check lang-check">
          <input
            type="checkbox"
            checked={aiLanguage.preserve_original_response}
            onChange={(event) => saveAiLanguage({ preserve_original_response: (event.target as HTMLInputElement).checked })}
          />
          {t("ai.language.preserve")}
        </label>
        <div class="field-row">
          <label for="lang-display">{t("ai.language.display")}</label>
          <select
            id="lang-display"
            class="dc-input"
            value={aiLanguage.translation_display}
            onChange={(event) => saveAiLanguage({ translation_display: (event.target as HTMLSelectElement).value as TranslationDisplay })}
          >
            <option value="original">{t("ai.language.display.original")}</option>
            <option value="translated">{t("ai.language.display.translated")}</option>
            <option value="both">{t("ai.language.display.both")}</option>
          </select>
        </div>
      </div>
      ) : null}

      {/* --------------------------------- translation engine (moved from Settings) */}
      {section === "engine" ? <TranslationEngineSection settings={settings} save={save} busy={busy} /> : null}

      {/* ----------------------------------------------------- translate tool */}
      {section === "translate" ? <TranslateToolSection settings={settings} currentTag={currentTag} /> : null}

      {/* --------------------------------------------- translation editor (Phase 7) */}
      {section === "editor" ? <TranslationEditorSection appVersion={appVersion} currentTag={currentTag} onExported={refreshPacks} /> : null}

      <ConfirmDialog
        open={confirmRemove !== null}
        title={t("languages.remove.confirmTitle")}
        message={t("languages.remove.confirmMessage", { name: confirmRemove?.name ?? "" })}
        confirmLabel={t("common.remove")}
        cancelLabel={t("common.cancel")}
        danger
        onConfirm={() => { if (confirmRemove) void removePack(confirmRemove); }}
        onCancel={() => setConfirmRemove(null)}
      />
    </section>
  );
}

/* ==================================================================== */
/* Translation engine — the settings panel moved here from its own       */
/* Settings tab. Same fields, same Rust contract, localized copy.        */
/* ==================================================================== */

function TranslationEngineSection({ settings, save, busy }: {
  settings: ReturnType<typeof useStore>["settings"];
  save: (patch: Record<string, unknown>, nextLocale?: string) => Promise<void>;
  busy: boolean;
}) {
  const translation = normalizeTranslationSettings(settings?.translation);
  const [probe, setProbe] = useState<Awaited<ReturnType<typeof cmd.translationProbe>> | null>(null);

  const updateTranslation = (patch: Partial<ReturnType<typeof normalizeTranslationSettings>>) => {
    void save({ translation: normalizeTranslationSettings({ ...translation, ...patch }) });
  };

  const clearCache = async () => {
    try {
      const removed = Number((await cmd.translationCacheClear()) ?? 0);
      toast("success", tPlural("translation.cacheRemoved", removed));
    } catch (error) {
      toast("error", t("translation.clearCacheFailed", { error: String(error) }));
    }
  };

  const runProbe = async () => {
    try {
      setProbe(await cmd.translationProbe());
    } catch (error) {
      toast("error", t("translation.statusFailed", { error: String(error) }));
    }
  };

  const apiProviders = settings?.providers?.api ?? [];

  return (
    <div class="dc-card translation-settings">
      <div class="dc-card-title"><h5>{t("translation.title")}</h5><p>{t("translation.subtitle")}</p></div>

      {groupHead(t("translation.routing"), "")}
        <div class="field-row">
          <label for="translation-routing">{t("translation.routingMode")}</label>
          <select id="translation-routing" class="dc-input" value={translation.routing}
            onChange={(e) => updateTranslation({ routing: (e.currentTarget as HTMLSelectElement).value as typeof translation.routing })}>
            {TRANSLATION_ROUTING_MODES.map((mode) => (
              <option key={mode.id} value={mode.id}>{t(ROUTE_KEY[mode.id].label)}</option>
            ))}
          </select>
        </div>
        <p class="field-hint">{t(ROUTE_KEY[translation.routing].hint)}</p>
        {cloudRoutingSelected(translation.routing) && !translation.cloud_consent ? (
          <p class="field-warn">{t("translation.cloudConsentWarning")}</p>
        ) : null}
        {translation.routing === "local_first" && !translation.cloud_consent ? (
          <p class="field-hint">{t("translation.localFallbackHint")}</p>
        ) : null}
        <div class="field-row">
          <label class="dc-check">
            <input type="checkbox" checked={translation.cloud_consent}
              onChange={(e) => updateTranslation({ cloud_consent: (e.currentTarget as HTMLInputElement).checked })} />
            {t("translation.cloudConsent")}
          </label>
        </div>

      {groupHead(t("translation.localRuntimes"), "")}
        <div class="field-row">
          <label for="translation-local-provider">{t("translation.localProvider")}</label>
          <select id="translation-local-provider" class="dc-input" value={translation.local_provider ?? ""}
            onChange={(e) => updateTranslation({ local_provider: ((e.currentTarget as HTMLSelectElement).value || null) as typeof translation.local_provider })}>
            <option value="">{t("providers.providerDefaultOllama")}</option>
            <option value="ollama">Ollama</option>
            <option value="lmstudio">LM Studio</option>
          </select>
        </div>
        <div class="field-row">
          <label for="translation-local-model">{t("translation.localModel")}</label>
          <input id="translation-local-model" class="dc-input" type="text" value={translation.local_model ?? ""}
            placeholder={t("providers.providerDefaultOllama")}
            onChange={(e) => updateTranslation({ local_model: (e.currentTarget as HTMLInputElement).value || null })} />
        </div>

      {groupHead(t("translation.hostedProvider"), "")}
        <div class="field-row">
          <label for="translation-cloud-provider">{t("translation.cloudProvider")}</label>
          <select id="translation-cloud-provider" class="dc-input" value={translation.cloud_provider_id ?? ""}
            onChange={(e) => updateTranslation({ cloud_provider_id: ((e.currentTarget as HTMLSelectElement).value || null) as typeof translation.cloud_provider_id })}>
            <option value="">{t("common.notSelected")}</option>
            {apiProviders.map((p) => (
              <option key={p.id} value={p.id}>{p.name || p.id}</option>
            ))}
          </select>
        </div>
        <div class="field-row">
          <label for="translation-cloud-model">{t("translation.cloudModel")}</label>
          <input id="translation-cloud-model" class="dc-input" type="text" value={translation.cloud_model ?? ""}
            placeholder={t("providers.providerDefaultOllama")}
            onChange={(e) => updateTranslation({ cloud_model: (e.currentTarget as HTMLInputElement).value || null })} />
        </div>
        {translation.routing === "manual" ? (
          <div class="field-row">
            <label for="translation-manual">{t("translation.manualProvider")}</label>
            <select id="translation-manual" class="dc-input" value={translation.manual_provider ?? ""}
              onChange={(e) => updateTranslation({ manual_provider: ((e.currentTarget as HTMLSelectElement).value || null) as typeof translation.manual_provider })}>
              <option value="">{t("common.notSelected")}</option>
              <option value="local:ollama">local:ollama</option>
              <option value="local:lmstudio">local:lmstudio</option>
              {apiProviders.map((p) => (
                <option key={p.id} value={`api:${p.id}`}>api:{p.name || p.id}</option>
              ))}
            </select>
          </div>
        ) : null}

      {groupHead(t("translation.cacheAndLimits"), "")}
        <div class="field-row">
          <label class="dc-check">
            <input type="checkbox" checked={translation.cache_enabled}
              onChange={(e) => updateTranslation({ cache_enabled: (e.currentTarget as HTMLInputElement).checked })} />
            {t("translation.cacheEnabled")}
          </label>
        </div>
        <div class="field-row">
          <label for="translation-cache-max">{t("translation.cacheEntries")}</label>
          <input id="translation-cache-max" class="dc-input" type="number" min="1" max="1000" value={translation.cache_max_entries}
            onChange={(e) => updateTranslation({ cache_max_entries: Number((e.currentTarget as HTMLInputElement).value) })} />
        </div>
        <div class="field-row">
          <label for="translation-timeout">{t("translation.timeout")}</label>
          <input id="translation-timeout" class="dc-input" type="number" min="5" max="300" value={translation.timeout_secs}
            onChange={(e) => updateTranslation({ timeout_secs: Number((e.currentTarget as HTMLInputElement).value) })} />
        </div>
        <div class="field-row">
          <div class="btn-row">
            <button type="button" class="btn-quiet" disabled={busy} onClick={() => { void clearCache(); }}>{t("translation.clearCache")}</button>
            <button type="button" class="btn-quiet" onClick={() => { void runProbe(); }}>{t("translation.checkStatus")}</button>
          </div>
        </div>
        {probe ? (
          <p class="field-hint" id="translation-probe-result">
            {probe.local
              ? t("translation.statusLocal", { runtime: probe.local.runtime, url: probe.local.url, model: probe.local.model })
              : t("translation.statusLocalNone")}
            {(() => {
              const cloud = probe.cloud;
              if (!cloud) return " " + t("translation.statusCloudNone");
              if ("provider_id" in cloud) {
                return " " + t("translation.statusCloud", { provider: cloud.provider_id, model: cloud.model });
              }
              return " " + t("translation.statusCloudError", { error: cloud.error });
            })()}
          </p>
        ) : null}
    </div>
  );
}

/* ==================================================================== */
/* Translate tool — one place to translate text with the engine above.   */
/* ==================================================================== */

function TranslateToolSection({ settings, currentTag }: {
  settings: ReturnType<typeof useStore>["settings"];
  currentTag: string;
}) {
  useLocale();
  const [text, setText] = useState("");
  const [target, setTarget] = useState(currentTag === "en-US" ? "en-US" : currentTag);
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<{ text: string; cached: boolean; protectedOnly: boolean; backend: string } | null>(null);
  const [view, setView] = useState<"both" | "translated">("both");
  const requestIdRef = useRef<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const allTags = [...BUNDLED_LOCALES.map((l) => l.tag), ...installedTags()];

  const translate = async () => {
    if (!text.trim()) {
      setError(t("translate.emptyInput"));
      return;
    }
    setError(null);
    setRunning(true);
    const requestId = newRequestId();
    requestIdRef.current = requestId;
    try {
      const outcome = await cmd.translateText(requestId, text, target);
      setResult({ text: outcome.text, cached: outcome.cached, protectedOnly: outcome.protected_only, backend: outcome.backend });
    } catch (err) {
      setError(t("translate.failed", { error: String(err) }));
    } finally {
      setRunning(false);
      requestIdRef.current = null;
    }
  };

  const cancel = async () => {
    if (requestIdRef.current) {
      try { await cmd.translateCancel(requestIdRef.current); } catch { /* already finished */ }
      setRunning(false);
    }
  };

  const copyResult = async () => {
    if (!result) return;
    try {
      await navigator.clipboard.writeText(result.text);
      toast("success", t("states.copiedToast"));
    } catch {
      toast("error", t("common.error", { error: "clipboard" }));
    }
  };

  const configReady = normalizeTranslationSettings(settings?.translation);

  return (
    <div class="dc-card translate-tool">
      <div class="dc-card-title"><h5>{t("translate.title")}</h5><p>{t("translate.subtitle")}</p></div>
      <div class="field-row">
        <label for="translate-target">{t("translate.targetLanguage")}</label>
        <select id="translate-target" class="dc-input" value={target} onChange={(e) => setTarget((e.currentTarget as HTMLSelectElement).value)}>
          {allTags.map((tag) => (
            <option key={tag} value={tag}>{localeNameOf(tag)} ({tag})</option>
          ))}
        </select>
      </div>
      <div class="field-row">
        <label for="translate-input">{t("translate.input")}</label>
        <textarea
          id="translate-input"
          class="dc-input translate-input"
          rows={4}
          dir="auto"
          placeholder={t("translate.inputPlaceholder")}
          value={text}
          onInput={(e) => setText((e.currentTarget as HTMLTextAreaElement).value)}
        />
        <span class="dc-muted">{t("translate.chars", { count: text.length })}</span>
      </div>
      <div class="field-row">
        <div class="btn-row">
          <button type="button" class="btn-yes" disabled={running} onClick={() => void translate()}>{running ? t("translate.translating") : t("translate.translateNow")}</button>
          {running ? <button type="button" class="btn-quiet" onClick={() => void cancel()}>{t("translate.cancel")}</button> : null}
        </div>
        {!configReady.cloud_consent && cloudRoutingSelected(configReady.routing) ? (
          <p class="field-warn">{t("translation.cloudConsentWarning")}</p>
        ) : null}
      </div>
      {error ? <p class="field-warn" role="alert">{error}</p> : null}
      {result ? (
        <div class="translate-result">
          <div class="settings-group-head">
            <h4>{t("translate.result")}</h4>
            <span class="dim">
              {result.cached ? t("translate.cached") : ""}
            </span>
          </div>
          <div class="field-row">
            <div class="btn-row">
              {(["both", "translated"] as const).map((mode) => (
                <button key={mode} type="button" class={`btn-quiet${view === mode ? " active" : ""}`} onClick={() => setView(mode)}>
                  {mode === "both" ? t("translate.showBoth") : t("translate.resultTranslated")}
                </button>
              ))}
              <button type="button" class="btn-quiet" onClick={() => void copyResult()}>{t("common.copy")}</button>
            </div>
          </div>
          {view === "both" ? (
            <>
              <p class="dc-muted">{t("translate.resultOriginal")}</p>
              <pre class="translate-text" dir="auto">{text}</pre>
              <p class="dc-muted">{t("translate.resultTranslated")}</p>
            </>
          ) : null}
          <pre class="translate-text" dir="auto">{result.text}</pre>
        </div>
      ) : null}
    </div>
  );
}

function localeNameOf(tag: string): string {
  const bundled = BUNDLED_LOCALES.find((l) => l.tag === tag);
  return bundled?.nativeName ?? tag;
}

/* ==================================================================== */
/* Translation editor (Phase 7) — edit any language, save drafts, get    */
/* machine suggestions through the engine, export as .nelanguage.        */
/* ==================================================================== */

function TranslationEditorSection({ appVersion, currentTag, onExported }: {
  appVersion: string;
  currentTag: string;
  onExported: () => Promise<void>;
}) {
  useLocale();
  const settings = useStore().settings;
  const [tag, setTag] = useState(currentTag === "en-US" ? "en-US" : currentTag);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<"all" | "untranslated" | "incomplete">("all");
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [previewOn, setPreviewOn] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const [busy, setBusy] = useState(false);
  const [suggest, setSuggest] = useState<{ key: string; value: string; provider: string } | null>(null);
  const [suggestingKey, setSuggestingKey] = useState<string | null>(null);

  useEffect(() => {
    setDrafts(loadDrafts(tag));
    return () => clearDraftPreview();
  }, [tag]);

  const base = tableForLocale(tag) ?? {};
  const allTags = [...BUNDLED_LOCALES.map((l) => l.tag), ...installedTags()];

  const rows = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return CATALOG_KEYS.filter((key) => {
      const en = ENGLISH[key];
      const current = typeof drafts[key] === "string" ? drafts[key] : (base[key] ?? en);
      if (needle && ![key, en, current].some((v) => v.toLowerCase().includes(needle))) return false;
      if (filter === "untranslated") {
        const bundledBase = tag === "en-US" ? en : (base[key] ?? "");
        return !bundledBase && drafts[key] === undefined;
      }
      if (filter === "incomplete") {
        const enPh = (en.match(/\{[a-zA-Z0-9_]+\}/g) ?? []).sort().join(",");
        const curPh = (current.match(/\{[a-zA-Z0-9_]+\}/g) ?? []).sort().join(",");
        return current.trim() === "" || (enPh !== "" && enPh !== curPh);
      }
      return true;
    });
  }, [query, filter, drafts, base, tag]);

  const setDraft = (key: CatalogKey, value: string) => {
    setDrafts((prev) => ({ ...prev, [key]: value }));
  };

  const revertEntry = (key: CatalogKey) => {
    setDrafts((prev) => {
      const next = { ...prev };
      delete next[key];
      return next;
    });
    toast("success", t("langedit.entryReverted"));
  };

  const persistDrafts = () => {
    saveDrafts(tag, drafts);
    toast("success", t("langedit.draftSaved"));
  };

  const resetLanguage = () => {
    try {
      globalThis.localStorage?.removeItem(draftKey(tag));
    } catch {
      // Storage may be unavailable; the in-memory drafts reset regardless.
    }
    setDrafts({});
    setConfirmReset(false);
    toast("success", t("langedit.resetDone", { name: localeNameOf(tag) }));
  };

  const togglePreview = () => {
    if (previewOn) {
      clearDraftPreview();
      setPreviewOn(false);
    } else {
      setDraftPreview(tag, drafts);
      setPreviewOn(true);
    }
  };

  const suggestFor = async (key: CatalogKey) => {
    setSuggestingKey(key);
    try {
      const outcome = await cmd.translateText(newRequestId(), ENGLISH[key], tag);
      setSuggest({ key, value: outcome.text, provider: outcome.backend || "engine" });
    } catch (error) {
      toast("error", t("translate.failed", { error: String(error) }));
    } finally {
      setSuggestingKey(null);
    }
  };

  const exportPack = async () => {
    setBusy(true);
    try {
      const merged: Record<string, string> = {};
      for (const key of CATALOG_KEYS) {
        merged[key] = typeof drafts[key] === "string" ? drafts[key] : (base[key] ?? ENGLISH[key]);
      }
      const path = await cmd.languagePackExport(tag, localeNameOf(tag), {
        strings: { ...CATALOG },
        translations: merged,
        author: "Neelima user",
        description: "",
      });
      await onExported();
      toast("success", t("langedit.exportDone", { file: path ? String(path).split(/[\\/]/).pop() ?? String(path) : `${tag}.nelanguage` }));
    } catch (error) {
      toast("error", t("langedit.exportFailed", { error: String(error) }));
    } finally {
      setBusy(false);
    }
  };

  const translationConfig = normalizeTranslationSettings(settings?.translation);
  const suggestionsAvailable = Boolean(translationConfig);

  return (
    <div class="dc-card translation-editor">
      <div class="dc-card-title"><h5>{t("langedit.title")}</h5><p>{t("langedit.subtitle")}</p></div>
      <div class="field-row">
        <label for="langedit-language">{t("langedit.language")}</label>
        <select id="langedit-language" class="dc-input" value={tag} onChange={(e) => setTag((e.currentTarget as HTMLSelectElement).value)}>
          {allTags.map((t2) => (
            <option key={t2} value={t2}>{localeNameOf(t2)} ({t2})</option>
          ))}
        </select>
      </div>
      <div class="field-row">
        <input
          class="dc-input lang-search"
          type="search"
          placeholder={t("langedit.searchPlaceholder")}
          aria-label={t("langedit.searchPlaceholder")}
          value={query}
          onInput={(e) => setQuery((e.currentTarget as HTMLInputElement).value)}
        />
        <div class="btn-row" role="group" aria-label={t("langedit.filter.all")}>
          {([
            ["all", "langedit.filter.all"],
            ["untranslated", "langedit.filter.untranslated"],
            ["incomplete", "langedit.filter.incomplete"],
          ] as const).map(([id, key]) => (
            <button key={id} type="button" class={`btn-quiet${filter === id ? " active" : ""}`} onClick={() => setFilter(id)}>
              {t(key)}
            </button>
          ))}
        </div>
      </div>
      <p class="dc-muted">{t("langedit.entriesShown", { shown: formatNumber(rows.length), total: formatNumber(CATALOG_KEYS.length) })}</p>
      <table class="dc-table langedit-table">
        <thead>
          <tr>
            <th scope="col">{t("langedit.colKey")}</th>
            <th scope="col">{t("langedit.colEnglish")}</th>
            <th scope="col">{t("langedit.colTranslation")}</th>
            <th scope="col"><span class="visually-hidden">{t("common.actions")}</span></th>
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 ? (
            <tr><td colSpan={4} class="dc-muted">{t("langedit.noKeys")}</td></tr>
          ) : rows.map((key) => {
            const en = ENGLISH[key];
            const draftValue = drafts[key];
            const value = typeof draftValue === "string" ? draftValue : (base[key] ?? en);
            const enPh = (en.match(/\{[a-zA-Z0-9_]+\}/g) ?? []).sort().join(",");
            const valPh = (value.match(/\{[a-zA-Z0-9_]+\}/g) ?? []).sort().join(",");
            const badPlaceholder = enPh !== "" && enPh !== valPh;
            const empty = value.trim() === "";
            const suggesting = suggestingKey === key;
            return (
              <tr key={key}>
                <td><code>{key}</code></td>
                <td class="langedit-source">{en}</td>
                <td>
                  <input
                    class="dc-input langedit-input"
                    type="text"
                    dir="auto"
                    value={value}
                    aria-label={`${t("langedit.colTranslation")}: ${key}`}
                    onChange={(e) => setDraft(key, (e.currentTarget as HTMLInputElement).value)}
                  />
                  {typeof draftValue === "string" ? <span class="dc-badge">{t("langedit.draftBadge")}</span> : null}
                  {badPlaceholder ? <p class="field-warn">{t("langedit.invalidPlaceholder", { expected: enPh })}</p> : null}
                  {empty ? <p class="field-hint">{t("langedit.emptyTranslation")}</p> : null}
                  {suggest && suggest.key === key ? (
                    <div class="langedit-suggest">
                      <p class="field-hint">{t("langedit.suggestionReady", { provider: suggest.provider })}</p>
                      <p class="langedit-suggest-text" dir="auto">{suggest.value}</p>
                      <div class="btn-row">
                        <button type="button" class="btn-quiet" onClick={() => { setDraft(key, suggest.value); setSuggest(null); }}>
                          {t("langedit.acceptSuggestion")}
                        </button>
                        <button type="button" class="btn-quiet" onClick={() => setSuggest(null)}>{t("langedit.rejectSuggestion")}</button>
                      </div>
                    </div>
                  ) : null}
                </td>
                <td class="dc-actions">
                  <button
                    type="button"
                    class="btn-quiet"
                    disabled={!suggestionsAvailable || suggesting}
                    title={suggestionsAvailable ? undefined : t("langedit.suggestNeedsEngine")}
                    onClick={() => void suggestFor(key)}
                  >
                    {suggesting ? t("langedit.suggesting") : t("langedit.suggest")}
                  </button>
                  {typeof draftValue === "string" ? (
                    <button type="button" class="btn-quiet" onClick={() => revertEntry(key)}>{t("langedit.revertEntry")}</button>
                  ) : null}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <div class="field-row">
        <div class="btn-row">
          <button type="button" class="btn-yes" onClick={persistDrafts}>{t("langedit.saveDraft")}</button>
          <button type="button" class="btn-quiet" onClick={togglePreview}>{previewOn ? t("common.off") : t("langedit.preview")}</button>
          <button type="button" class="btn-quiet" onClick={() => setConfirmReset(true)}>{t("langedit.resetLanguage")}</button>
          <button type="button" class="btn-yes" disabled={busy} onClick={() => void exportPack()}>{t("langedit.exportPack")}</button>
        </div>
        <span class="dc-muted">{appVersion}</span>
      </div>
      {previewOn ? <p class="field-hint">{t("langedit.previewNote")}</p> : null}
      <ConfirmDialog
        open={confirmReset}
        title={t("langedit.resetConfirmTitle")}
        message={t("langedit.resetConfirmMessage", { name: localeNameOf(tag) })}
        confirmLabel={t("common.confirm")}
        cancelLabel={t("common.cancel")}
        danger
        onConfirm={resetLanguage}
        onCancel={() => setConfirmReset(false)}
      />
    </div>
  );
}

export default LanguagesPane;
