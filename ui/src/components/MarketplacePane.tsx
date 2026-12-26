// Marketplace (remade in v2.6.0): a real marketplace surface — hero search,
// featured sources, an inline "Add from GitHub" flow, and the installed-skill
// shelf as a card grid — over the SAME backend contract as before: preview a
// public GitHub skill, review it, install/update into the app library or the
// workspace, and manage installed skills. Nothing about what is stored,
// fetched or executed changed: browsing contacts GitHub only when Preview is
// clicked, imported instructions stay untrusted, and no script/hook from an
// imported skill is ever run. The Adapter Inspector keeps its original flow.
import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import { setState, toast, useStore } from "../store";
import { cmd } from "../tauri";
import { Icon, type IconName } from "./Icon";
import { Button, ConfirmDialog, EmptyState, StatusChip } from "./ui";
import { SkillRow } from "./SkillRow";
import { skillCanDetach, type Skill } from "../skills";
type Preview = { repo: string; branch: string; path: string; id: string; name: string; description: string; license: string; files: { path: string; size: number }[]; skill_md: string; installed: boolean; installed_origin?: string | null };

const MARKET_TABS: { id: "skills" | "adapters"; label: string; icon: IconName }[] = [
  { id: "skills", label: "Skills", icon: "blocks" },
  { id: "adapters", label: "Provider adapters", icon: "compass" },
];

export function MarketplacePane() {
  const s = useStore();
  const [tab, setTab] = useState<"skills" | "adapters">("skills");
  const [inspName, setInspName] = useState("");
  const [inspUrl, setInspUrl] = useState("");
  const [captured, setCaptured] = useState<{ kind: string; selector: string }[]>([]);
  const [confirm, setConfirm] = useState<{ resolve: (v: boolean) => void; title: string; message: string; confirmLabel?: string } | null>(null);
  const ask = (title: string, message: string, confirmLabel?: string): Promise<boolean> =>
    new Promise((resolve) => setConfirm({ resolve, title, message, confirmLabel }));
  const [busy, setBusy] = useState<string | null>(null);
  const [skills, setSkills] = useState<Skill[]>([]);
  const [repoUrl, setRepoUrl] = useState("");
  const [branch, setBranch] = useState("main");
  const [subdir, setSubdir] = useState("");
  const [location, setLocation] = useState<"app" | "workspace">("app");
  const [preview, setPreview] = useState<Preview | null>(null);
  const [reviewed, setReviewed] = useState<{ skill: Skill; text: string } | null>(null);
  const [filter, setFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [sourceFilter, setSourceFilter] = useState("");
  const [loading, setLoading] = useState(false);
  // One detach at a time; the ref closes the confirm-to-render race.
  const detachInFlight = useRef(false);
  const [detaching, setDetaching] = useState<string | null>(null);
  const replaceBlocked = !!preview && preview.installed && preview.installed_origin !== "github";
  const installedOriginText = preview?.installed_origin === "local" ? "local" : "of unknown origin";

  // True only when the backend list was re-read, so a detach cannot claim a
  // Local transition from a failed refresh.
  const refreshSkills = async (): Promise<boolean> => { try { setSkills(await cmd.skillsList()); return true; } catch (e) { toast("error", `Could not load installed skills: ${String(e)}`); return false; } };
  // 3S-3: a Marketplace write changes what the composer may offer.
  const bumpComposerSkills = () => setState((current) => ({ skillsRevision: (current.skillsRevision ?? 0) + 1 }));
  useEffect(() => { void refreshSkills(); }, []);
  const visibleSkills = useMemo(() => skills.filter((k) =>
    (!filter || `${k.name} ${k.description} ${k.id}`.toLowerCase().includes(filter.toLowerCase())) &&
    (!sourceFilter || k.source_repo.toLowerCase().includes(sourceFilter.toLowerCase())) &&
    (statusFilter === "all" || (statusFilter === "enabled" ? k.enabled : !k.enabled))), [skills, filter, sourceFilter, statusFilter]);

  const fetchPreview = async () => {
    if (!repoUrl.trim()) { toast("warn", "Enter the public GitHub repository URL."); return; }
    setLoading(true); setPreview(null); setReviewed(null);
    try { setPreview(await cmd.skillPreview(repoUrl.trim(), branch.trim() || "main", subdir.trim(), location)); }
    catch (e) { toast("error", String(e)); }
    finally { setLoading(false); }
  };

  const inspect = async (skill: Skill) => {
    try { setReviewed({ skill, text: await cmd.skillRead(skill.location, skill.id) }); }
    catch (e) { toast("error", String(e)); }
  };

  const checkUpdate = async (skill: Skill) => {
    setLoading(true); setReviewed(null); setPreview(null);
    try {
      const [remote, local] = await Promise.all([cmd.skillUpdatePreview(skill.location, skill.id), cmd.skillRead(skill.location, skill.id)]);
      setPreview(remote); setReviewed({ skill, text: local }); setLocation(skill.location as "app" | "workspace");
    } catch (e) { toast("error", `Update check failed: ${String(e)}`); }
    finally { setLoading(false); }
  };

  const install = async () => {
    if (!preview) return;
    if (replaceBlocked) { toast("error", "This installed skill is local or has no trustworthy source, so a GitHub install cannot replace it."); return; }
    if (preview.installed && !reviewed) { toast("warn", "Review the installed and remote SKILL.md before replacing it."); return; }
    const updating = preview.installed;
    const licenseNotice = preview.license === "unknown" ? "License: unknown. Review the repository license and permissions before use." : `License: ${preview.license}. Review its terms before use.`;
    const action = updating ? "Update" : "Install";
    if (!(await ask(`Install ${preview.name}?`, `${action} skill '${preview.name}' into ${location === "app" ? "Neelima's local skill library" : "this workspace's .neelima/skills"}?\n\n${licenseNotice}\n\nUser-edited files will be preserved.`))) return;
    setLoading(true);
    try { await cmd.skillInstall(preview, location, updating); setPreview(null); setReviewed(null); await refreshSkills(); bumpComposerSkills(); toast("success", `${action} complete. Skill content remains local until you explicitly select it for a task.`); }
    catch (e) { toast("error", String(e)); }
    finally { setLoading(false); }
  };

  // 3S-5J: same rule as Settings. Marketplace stays list-only for local
  // skills; detaching never adds editing controls here.
  const detach = async (skill: Skill) => {
    if (detachInFlight.current) return;
    if (!(await ask("Detach from GitHub?", "Detach this skill from GitHub? Its files and enabled state will stay unchanged, but GitHub updates will stop. This cannot be undone.", "Detach"))) return;
    if (detachInFlight.current) return;
    detachInFlight.current = true;
    setDetaching(skill.id);
    try {
      await cmd.skillDetach(skill.id);
      const refreshed = await refreshSkills();
      bumpComposerSkills();
      if (refreshed) toast("success", "Skill detached successfully. It is now locally managed.");
      else toast("warn", "The skill was detached, but the list could not be refreshed. Reopen this view to see its new state.");
    } catch (e) { toast("error", `Detach failed: ${String(e)}`); }
    finally { detachInFlight.current = false; setDetaching(null); }
  };

  const startInspector = async () => {
    if (!inspName.trim() || !inspUrl.trim()) { toast("warn", "Give the provider a name and a chat URL."); return; }
    setCaptured([]);
    try { await cmd.inspectorStart(inspName.trim(), inspUrl.trim()); setState({ view: "provider", providerAuthOpen: true }); toast("info", "Use the on-demand provider window to inspect this site, then return to Marketplace."); setBusy("ready"); }
    catch (e) { toast("error", String(e)); }
  };
  const capture = async (kind: string) => { try { const r = await cmd.inspectorCapture(kind); setCaptured((c) => [...c.filter((x) => x.kind !== kind), r]); toast("info", `${kind}: ${r.selector}`); } catch (e) { toast("error", String(e)); } };

  const enabledCount = skills.filter((k) => k.enabled).length;

  return <div class="pane page-pane marketplace-pane">
    <header class="page-head market-hero">
      <div class="market-hero-copy">
        <div class="eyebrow">Workspace utilities</div>
        <h2 class="page-title market-hero-title">
          <span class="market-hero-mark" aria-hidden="true"><Icon name="blocks" size={22} /></span>
          Marketplace
        </h2>
        <p class="page-sub">Find, review and install skills; build provider adapters. Everything stays local until you send it to a task.</p>
        <div class="market-hero-stats" aria-label="Marketplace status">
          <span class="market-stat"><b>{skills.length}</b> installed</span>
          <span class="market-stat"><b>{enabledCount}</b> enabled</span>
          <span class="market-stat"><b>{s.adapters.length}</b> adapter{s.adapters.length === 1 ? "" : "s"}</span>
          <StatusChip tone="muted">local-first</StatusChip>
        </div>
      </div>
      <div class="page-actions">
        <button class="btn-quiet" onClick={() => setState({ view: "files" })}><Icon name="folder" size={14} /> Project files</button>
        <button class="btn-quiet" onClick={() => setState({ view: "automations" })}><Icon name="clock" size={14} /> Automations</button>
      </div>
    </header>

    <div class="market-tabs" role="tablist" aria-label="Marketplace sections">
      {MARKET_TABS.map((item) => (
        <button
          key={item.id}
          type="button"
          role="tab"
          id={`market-tab-${item.id}`}
          aria-selected={tab === item.id}
          aria-controls={`market-panel-${item.id}`}
          class={tab === item.id ? "active" : ""}
          onClick={() => setTab(item.id)}
        >
          <Icon name={item.icon} size={14} /> {item.label}
        </button>
      ))}
    </div>

    <div class="page-stack market-stack">
    <div id="market-panel-skills" role="tabpanel" aria-labelledby="market-tab-skills" hidden={tab !== "skills"} class="page-stack">

      <section class="market-featured" aria-label="Featured skill sources">
        <button class="market-featured-tile" onClick={() => void cmd.openGitHub("https://github.com/search?q=SKILL.md+agent+skills&type=code").catch((e) => toast("error", String(e)))}>
          <span class="market-featured-icon"><Icon name="search" size={18} /></span>
          <span class="market-featured-copy">
            <b>Find SKILL.md files</b>
            <span>GitHub public code search</span>
          </span>
          <span class="market-featured-go"><Icon name="arrow-up-right" size={14} /></span>
        </button>
        <button class="market-featured-tile" onClick={() => void cmd.openGitHub("https://github.com/search?q=agent+skills&type=repositories").catch((e) => toast("error", String(e)))}>
          <span class="market-featured-icon"><Icon name="blocks" size={18} /></span>
          <span class="market-featured-copy">
            <b>Skill collections</b>
            <span>Inspect repository contents and license</span>
          </span>
          <span class="market-featured-go"><Icon name="arrow-up-right" size={14} /></span>
        </button>
        <div class="market-featured-note" role="note">
          <Icon name="shield" size={15} />
          <span><b>Review before you install.</b> Browsing contacts GitHub. Imported instructions may be malicious; nothing is fetched until you click Preview, and Neelima never runs scripts or hooks from an imported skill.</span>
        </div>
      </section>

      <section class="card market-add" aria-labelledby="market-add-title">
        <div class="market-add-head">
          <h3 id="market-add-title"><Icon name="git-branch" size={15} /> Add from GitHub</h3>
          <p class="market-card-sub">Public repository with a directory-based skill: a <code>SKILL.md</code> plus bounded regular supporting files. Cursor <code>.mdc</code> rules and other formats are not automatically interchangeable and are not imported.</p>
        </div>
        <div class="market-add-form">
          <label class="market-field market-field-wide">
            <span>Repository URL</span>
            <input aria-label="GitHub repository URL" placeholder="https://github.com/owner/repository" value={repoUrl} onInput={(e: any) => setRepoUrl(e.currentTarget.value)} />
          </label>
          <label class="market-field">
            <span>Branch</span>
            <input aria-label="Branch" placeholder="main" value={branch} onInput={(e: any) => setBranch(e.currentTarget.value)} />
          </label>
          <label class="market-field">
            <span>Subdirectory</span>
            <input aria-label="Skill subdirectory" placeholder="skills/review" value={subdir} onInput={(e: any) => setSubdir(e.currentTarget.value)} />
          </label>
          <label class="market-field">
            <span>Install location</span>
            <select aria-label="Install location" value={location} onChange={(e: any) => setLocation(e.currentTarget.value)}>
              <option value="app">Neelima skill library</option>
              <option value="workspace" disabled={!s.activeWorkspacePath}>Current workspace (.neelima/skills)</option>
            </select>
          </label>
          <div class="market-field market-field-action">
            <Button variant="primary" disabled={loading} onClick={() => void fetchPreview()}>{loading ? "Working…" : "Preview skill"}</Button>
          </div>
        </div>
        <small class="market-footnote">Public repositories only; no GitHub token is sent. API limits apply. Private repository import is not supported.</small>
        {preview ? <div class="skill-preview market-preview">
          <div class="market-preview-head">
            <div class="market-preview-copy">
              <h4>{preview.name}</h4>
              <p>{preview.description || "No description in SKILL.md frontmatter."}</p>
            </div>
            {preview.installed ? (
              <StatusChip tone={replaceBlocked ? "warn" : "ok"} class="market-preview-chip">
                {replaceBlocked ? `${preview.installed_origin === "local" ? "local" : "unknown origin"} skill` : "already installed"}
              </StatusChip>
            ) : null}
          </div>
          {replaceBlocked ? <div class="market-note market-note-warn" role="alert">
            <span class="market-note-icon"><Icon name="alert" size={15} /></span>
            <span>This installed skill is {installedOriginText}; a GitHub install cannot replace it. Edit it in place or uninstall it first.</span>
          </div> : null}
          <dl class="market-meta">
            <div><dt>Source</dt><dd>{preview.repo} / {preview.branch}{preview.path ? ` / ${preview.path}` : ""}</dd></div>
            <div><dt>License</dt><dd>{preview.license === "unknown" ? "Unknown — review repository terms; not approved for use." : preview.license}</dd></div>
            <div><dt>Files ({preview.files.length})</dt><dd>{preview.files.map((f) => f.path).join(", ")}</dd></div>
          </dl>
          {reviewed ? <div class="skill-diff market-diff">
            <h4>Installed SKILL.md versus GitHub preview</h4>
            <div class="skill-diff-columns">
              <pre><b>Installed{reviewed.skill.modified_files.includes("SKILL.md") ? " (locally edited; will be preserved)" : ""}</b>{reviewed.text}</pre>
              <pre><b>GitHub preview</b>{preview.skill_md}</pre>
            </div>
          </div> : null}
          <details class="market-details">
            <summary><Icon name="file" size={14} /> Preview SKILL.md</summary>
            <pre class="skill-markdown-preview">{preview.skill_md}</pre>
          </details>
          <div class="market-preview-actions">
            <Button variant="primary" disabled={loading || replaceBlocked || (preview.installed && !reviewed)} onClick={() => void install()}>
              {replaceBlocked ? "GitHub cannot replace this skill" : preview.installed ? "Confirm update" : "Install skill"}
            </Button>
          </div>
        </div> : null}
      </section>

      <section class="card market-installed" aria-labelledby="market-installed-title">
        <div class="market-installed-head">
          <div>
            <h3 id="market-installed-title">Installed skills</h3>
            <p class="market-card-sub">{skills.length === 0 ? "No skills installed yet — add one from GitHub above." : `${visibleSkills.length} of ${skills.length} skill${skills.length === 1 ? "" : "s"} shown`} · skills stay local until you select them for a task.</p>
          </div>
          <Button variant="ghost" class="market-refresh" onClick={() => void refreshSkills()}><Icon name="refresh" size={14} /> Refresh</Button>
        </div>
        <div class="market-filters">
          <div class="search-field market-filter-search">
            <Icon name="search" size={15} />
            <input aria-label="Filter skills" placeholder="Search installed skills" value={filter} onInput={(e: any) => setFilter(e.currentTarget.value)} />
          </div>
          <div class="search-field market-filter-search">
            <Icon name="folder" size={15} />
            <input aria-label="Filter source repository" placeholder="Filter source repository" value={sourceFilter} onInput={(e: any) => setSourceFilter(e.currentTarget.value)} />
          </div>
          <label class="market-filter-select">
            <span class="sr-only">Filter enabled status</span>
            <select aria-label="Filter enabled status" value={statusFilter} onChange={(e: any) => setStatusFilter(e.currentTarget.value)}>
              <option value="all">All statuses</option>
              <option value="enabled">Enabled</option>
              <option value="disabled">Disabled</option>
            </select>
          </label>
        </div>
        {visibleSkills.length === 0 ? (
          <EmptyState class="market-empty" icon="blocks" title={skills.length === 0 ? "No skills installed yet" : "No installed skills match"}>
            {skills.length === 0 ? "Choose a compatible repository above to preview and install." : "Clear a filter or choose a different status."}
          </EmptyState>
        ) : (
          <div class="market-shelf">
            {visibleSkills.map((skill) => <SkillRow
              key={`${skill.location}:${skill.id}`}
              skill={skill}
              busy={loading || detaching !== null}
              detaching={detaching === skill.id}
              onDetach={skillCanDetach(skill) ? () => void detach(skill) : undefined}
              onToggle={async (enabled) => { try { await cmd.skillSetEnabled(skill.location, skill.id, enabled); await refreshSkills(); bumpComposerSkills(); } catch (err) { toast("error", String(err)); } }}
              onInspect={() => void inspect(skill)}
              onCheckUpdate={() => void checkUpdate(skill)}
              onReveal={async () => { try { await cmd.skillReveal(skill.location, skill.id); } catch (e) { toast("error", String(e)); } }}
              onUninstall={async () => { if (!(await ask(`Uninstall ${skill.name}?`, "This removes its installed folder, including any edits inside it."))) return; try { await cmd.skillUninstall(skill.location, skill.id); setReviewed(null); await refreshSkills(); bumpComposerSkills(); } catch (e) { toast("error", String(e)); } }}
              inspectedText={reviewed?.skill.id === skill.id && !preview ? reviewed.text : null}
            />)}
          </div>
        )}
      </section>
    </div>

    <div id="market-panel-adapters" role="tabpanel" aria-labelledby="market-tab-adapters" hidden={tab !== "adapters"} class="page-stack">
      <section class="card market-adapters" aria-labelledby="market-adapters-title">
        <div class="market-installed-head">
          <div>
            <h3 id="market-adapters-title">Installed adapters</h3>
            <p class="market-card-sub">Provider adapters are plain JSON files, hot-reloaded on save. The Inspector records selectors by clicking the elements in the real provider page.</p>
          </div>
          <StatusChip tone="muted" class="market-card-chip">{s.adapters.length} adapter{s.adapters.length === 1 ? "" : "s"}</StatusChip>
        </div>
        {s.adapters.length === 0 ? (
          <EmptyState icon="compass" title="No adapters installed yet">
            Create one with the Adapter Inspector below, or add a JSON file to the adapters folder.
          </EmptyState>
        ) : (
          <div class="market-adapter-list">
            {s.adapters.map((a) => (
              <div class="market-adapter-row" key={a.id}>
                <span class="market-adapter-icon"><Icon name="compass" size={16} /></span>
                <div class="market-adapter-copy">
                  <div class="market-adapter-title">
                    <b>{a.name}</b>
                    {a.built_in ? <StatusChip tone="muted" class="market-adapter-chip">built-in</StatusChip> : null}
                  </div>
                  <span class="market-adapter-url">{a.url}</span>
                </div>
              </div>
            ))}
          </div>
        )}
        <div class="market-card-actions">
          <Button variant="ghost" class="market-refresh" onClick={() => cmd.adaptersOpenFolder()}><Icon name="folder" size={14} /> Open adapters folder</Button>
        </div>
      </section>

      <section class="card market-inspector" aria-labelledby="market-inspector-title">
        <div class="market-installed-head">
          <div>
            <h3 id="market-inspector-title">Create with the Adapter Inspector</h3>
            <p class="market-card-sub">Open a real provider page, log in, then capture the input, send button and assistant reply selectors.</p>
          </div>
          <StatusChip tone={busy === "ready" ? "ok" : "muted"} class="market-card-chip">{busy === "ready" ? "In progress" : "Inspector"}</StatusChip>
        </div>
        <div class="add-form market-add-form market-inspector-form">
          <label class="market-field">
            <span>Provider name</span>
            <input aria-label="Provider name" placeholder="Provider name" value={inspName} onInput={(e: any) => setInspName(e.currentTarget.value)} />
          </label>
          <label class="market-field">
            <span>Chat URL</span>
            <input aria-label="Chat URL" placeholder="https://chat.example.com/" value={inspUrl} onInput={(e: any) => setInspUrl(e.currentTarget.value)} />
          </label>
          <div class="market-field market-field-action">
            <Button variant="primary" onClick={startInspector}>Open page with Inspector</Button>
          </div>
        </div>
        {busy === "ready" ? (
          <div class="market-inspector-steps">
            <div class="market-note" role="note">
              <span class="market-note-icon"><Icon name="info" size={15} /></span>
              <span>In the provider view: log in, open a chat, then capture matching elements.</span>
            </div>
            <ol class="market-steps">
              <li class="market-step">
                <span class="market-step-num">1</span>
                <div class="market-step-copy"><b>Input box</b><span>The message field where you type.</span></div>
                <Button variant="ghost" class="btn-quiet" onClick={() => capture("input")}>Capture input box</Button>
              </li>
              <li class="market-step">
                <span class="market-step-num">2</span>
                <div class="market-step-copy"><b>Send button</b><span>The button that submits the message.</span></div>
                <Button variant="ghost" class="btn-quiet" onClick={() => capture("send")}>Capture send button</Button>
              </li>
              <li class="market-step">
                <span class="market-step-num">3</span>
                <div class="market-step-copy"><b>Assistant message</b><span>The last reply in the conversation.</span></div>
                <Button variant="ghost" class="btn-quiet" onClick={() => capture("assistant")}>Capture last assistant message</Button>
              </li>
            </ol>
            {captured.length ? (
              <div class="market-captured">
                <div class="market-captured-head">Captured selectors</div>
                {captured.map((c) => (
                  <div class="market-captured-row" key={c.kind}>
                    <StatusChip tone="muted" class="market-captured-kind">{c.kind}</StatusChip>
                    <code>{c.selector}</code>
                  </div>
                ))}
              </div>
            ) : null}
            {captured.length >= 3 ? (
              <div class="market-preview-actions">
                <Button variant="primary" onClick={async () => { try { const a = await cmd.inspectorFinish(); const adapters = await cmd.adaptersList(); setState({ adapters }); toast("success", `Adapter "${a.name}" saved — it hot-reloaded.`); setBusy(null); } catch (e) { toast("error", String(e)); } }}>Save adapter</Button>
              </div>
            ) : null}
          </div>
        ) : null}
      </section>
    </div>
    </div>
    {confirm && (
      <ConfirmDialog
        open
        title={confirm.title}
        message={confirm.message}
        confirmLabel={confirm.confirmLabel}
        onConfirm={() => {
          confirm.resolve(true);
          return true;
        }}
        onCancel={() => {
          confirm.resolve(false);
          setConfirm(null);
        }}
      />
    )}
  </div>;
}

export default MarketplacePane;
