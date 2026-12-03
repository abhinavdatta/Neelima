// Skills manager, shared by Settings → Skills. Import from a public GitHub
// directory containing SKILL.md, preview it, then install/enable/disable.
// Same safety model as Marketplace: skills are untrusted text, never permissions.
import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import { setState, toast, useStore } from "../store";
import { cmd } from "../tauri";
import { Icon } from "./Icon";
import { ConfirmDialog } from "./ui";
import { SkillRow } from "./SkillRow";
import { SkillEditorDialog } from "./SkillEditorDialog";
import { SkillAuthorDialog } from "./SkillAuthorDialog";
import { skillCanDetach, type Skill } from "../skills";
type Preview = { repo: string; branch: string; path: string; id: string; name: string; description: string; license: string; files: { path: string; size: number }[]; skill_md: string; installed: boolean; installed_origin?: string | null };

export function SkillsPanel() {
  const s = useStore();
  const [skills, setSkills] = useState<Skill[]>([]);
  const [repoUrl, setRepoUrl] = useState("");
  const [branch, setBranch] = useState("main");
  const [subdir, setSubdir] = useState("");
  const [location, setLocation] = useState<"app" | "workspace">("app");
  const [preview, setPreview] = useState<Preview | null>(null);
  const [reviewed, setReviewed] = useState<{ skill: Skill; text: string } | null>(null);
  const [loading, setLoading] = useState(false);
  const [filter, setFilter] = useState("");
  const [confirm, setConfirm] = useState<{ resolve: (v: boolean) => void; title: string; message: string; danger?: boolean; confirmLabel?: string } | null>(null);
  const [editor, setEditor] = useState<{ open: boolean; skill: Skill | null }>({ open: false, skill: null });
  // One detach at a time. The ref closes the gap between the confirm click and
  // the first render that knows a request is in flight.
  const detachInFlight = useRef(false);
  const [detaching, setDetaching] = useState<string | null>(null);
  const [authoringOpen, setAuthoringOpen] = useState(false);
  // 3S-4a: local and manual providers only. Web authoring is deliberately not
  // offered here (and is rejected by the Rust authoring command as well).
  const authoringProviders = [
    ...(s.settings?.providers.ollama ? [{ id: "ollama", label: "Ollama (local)" }] : []),
    ...(s.settings?.providers.lmstudio ? [{ id: "lmstudio", label: "LM Studio (local)" }] : []),
    { id: "manual", label: "Manual relay (paste into a chat)" },
  ];
  // 3S-4b-3: web profiles are offered by the dialog itself (Coding-only), so the
  // panel passes the live mode, settings and adapters instead of pre-filtering
  // them into an unavailable list.
  const ask = (title: string, message: string, danger?: boolean, confirmLabel?: string): Promise<boolean> =>
    new Promise((resolve) => setConfirm({ resolve, title, message, danger, confirmLabel }));

  // Returns whether the backend list was actually re-read, so a detach never
  // claims a Local transition from a failed refresh.
  const refresh = async (): Promise<boolean> => { try { setSkills(await cmd.skillsList()); return true; } catch (e) { toast("error", String(e)); return false; } };
  // 3S-3: tell the composer its cached library is stale. Kept out of refresh()
  // so a plain re-read does not loop through the composer reload.
  const bumpComposerSkills = () => setState((current) => ({ skillsRevision: (current.skillsRevision ?? 0) + 1 }));
  useEffect(() => { void refresh(); }, []);

  const visible = useMemo(() => skills.filter((k) => !filter || `${k.name} ${k.description} ${k.id}`.toLowerCase().includes(filter.toLowerCase())), [skills, filter]);
  // Only a GitHub-origin install may be replaced through the install path.
  const replaceBlocked = !!preview && preview.installed && preview.installed_origin !== "github";
  const installedOriginText = preview?.installed_origin === "local" ? "local" : "of unknown origin";

  const fetchPreview = async () => {
    if (!repoUrl.trim()) { toast("warn", "Enter a public GitHub repository URL."); return; }
    setLoading(true); setPreview(null); setReviewed(null);
    try { setPreview(await cmd.skillPreview(repoUrl.trim(), branch.trim() || "main", subdir.trim(), location)); }
    catch (e) { toast("error", String(e)); }
    finally { setLoading(false); }
  };

  const install = async () => {
    if (!preview) return;
    // The Rust install command rejects this too; keeping it here prevents a
    // misleading "update" prompt for a skill GitHub does not own.
    if (replaceBlocked) { toast("error", "This installed skill is local or has no trustworthy source, so a GitHub install cannot replace it."); return; }
    if (preview.installed && !reviewed) { toast("warn", "Review the installed SKILL.md before replacing it (Check update on the installed list)."); return; }
    const updating = preview.installed;
    const licenseNotice = preview.license === "unknown" ? "License: unknown — review the repository before use." : `License: ${preview.license}.`;
    if (!(await ask(`${updating ? "Update" : "Install"} ${preview.name}?`, `${updating ? "Update" : "Install"} skill '${preview.name}' into ${location === "app" ? "Neelima's skill library" : "this workspace's .neelima/skills"}?\n\n${licenseNotice}`))) return;
    setLoading(true);
    try { await cmd.skillInstall(preview, location, updating); setPreview(null); setReviewed(null); await refresh(); bumpComposerSkills(); toast("success", "Skill ready. It is only used for tasks you explicitly select it for."); }
    catch (e) { toast("error", String(e)); }
    finally { setLoading(false); }
  };

  // 3S-5J: ownership transfer. The row only offers this for an app-library
  // GitHub skill, and Rust re-reads the manifest and decides. The skill is not
  // relabelled local here: the refreshed backend list is the only source.
  const detach = async (skill: Skill) => {
    if (detachInFlight.current) return;
    if (!(await ask("Detach from GitHub?", "Detach this skill from GitHub? Its files and enabled state will stay unchanged, but GitHub updates will stop. This cannot be undone.", false, "Detach"))) return;
    // A second confirm can land while the first request is still pending.
    if (detachInFlight.current) return;
    detachInFlight.current = true;
    setDetaching(skill.id);
    try {
      await cmd.skillDetach(skill.id);
      const refreshed = await refresh();
      bumpComposerSkills();
      if (refreshed) toast("success", "Skill detached successfully. It is now locally managed.");
      else toast("warn", "The skill was detached, but the list could not be refreshed. Reopen Skills to see its new state.");
    } catch (e) { toast("error", String(e)); }
    finally { detachInFlight.current = false; setDetaching(null); }
  };

  return (
    <>
    <div class="skills-panel">
      <div class="card skills-import">
        <h3>Add a skill from GitHub</h3>
        <p class="skill-safety-note">Skills are plain instructions — nothing runs from them. Nothing is fetched until you click Preview. Public repositories only.</p>
        <div class="skill-import-fields">
          <input aria-label="GitHub repository URL" placeholder="https://github.com/owner/repository" value={repoUrl} onInput={(e: any) => setRepoUrl(e.currentTarget.value)} />
          <input aria-label="Branch" placeholder="Branch" value={branch} onInput={(e: any) => setBranch(e.currentTarget.value)} />
          <input aria-label="Skill subdirectory" placeholder="Skill subdirectory (optional)" value={subdir} onInput={(e: any) => setSubdir(e.currentTarget.value)} />
          <select aria-label="Install location" value={location} onChange={(e: any) => setLocation(e.currentTarget.value)}>
            <option value="app">Neelima skill library</option>
            <option value="workspace" disabled={!s.activeWorkspacePath}>Current workspace (.neelima/skills)</option>
          </select>
          <button class="btn-ok" disabled={loading} onClick={() => void fetchPreview()}>{loading ? "Working…" : "Preview skill"}</button>
        </div>
        {preview ? (
          <div class="skill-preview">
            <h4>{preview.name} {preview.installed ? <span class="chip">{replaceBlocked ? `${preview.installed_origin === "local" ? "local" : "unknown origin"} skill` : "already installed"}</span> : null}</h4>
            <p>{preview.description || "No description in SKILL.md frontmatter."}</p>
            {replaceBlocked ? <p class="dim">This installed skill is {installedOriginText}; a GitHub install cannot replace it. Edit it in place or uninstall it first.</p> : null}
            <p><b>Source:</b> {preview.repo} / {preview.branch}{preview.path ? ` / ${preview.path}` : ""} · <b>License:</b> {preview.license}</p>
            <p><b>Files ({preview.files.length}):</b> {preview.files.map((f) => f.path).join(", ")}</p>
            {reviewed ? <div class="skill-diff"><h4>Installed vs GitHub preview</h4><div class="skill-diff-columns"><pre><b>Installed{reviewed.skill.modified_files.includes("SKILL.md") ? " (locally edited; will be preserved)" : ""}</b>{reviewed.text}</pre><pre><b>GitHub preview</b>{preview.skill_md}</pre></div></div> : null}
            <details><summary>Preview SKILL.md</summary><pre class="skill-markdown-preview">{preview.skill_md}</pre></details>
            <button class="btn-ok" disabled={loading || replaceBlocked || (preview.installed && !reviewed)} onClick={() => void install()}>{replaceBlocked ? "GitHub cannot replace this skill" : preview.installed ? "Confirm update" : "Install skill"}</button>
          </div>
        ) : null}
      </div>

      <div class="card">
        <div class="skills-list-head"><h3>Installed skills</h3><div class="skills-list-actions"><button class="btn-ok" onClick={() => setEditor({ open: true, skill: null })}>New local skill</button><button class="ghost" onClick={() => setAuthoringOpen(true)}>Draft with AI</button><button class="ghost" onClick={() => void refresh()}>Refresh</button></div></div>
        <div class="skills-filters"><input aria-label="Filter skills" placeholder="Filter by name or description" value={filter} onInput={(e: any) => setFilter(e.currentTarget.value)} /></div>
        {visible.length === 0 ? <p class="dim">No installed skills yet. Preview one above to add it.</p> : null}
        {visible.map((skill) => (
          <SkillRow
            key={`${skill.location}:${skill.id}`}
            skill={skill}
            busy={loading || detaching !== null}
            detaching={detaching === skill.id}
            onDetach={skillCanDetach(skill) ? () => void detach(skill) : undefined}
            onToggle={async (enabled) => { try { await cmd.skillSetEnabled(skill.location, skill.id, enabled); await refresh(); bumpComposerSkills(); } catch (err) { toast("error", String(err)); } }}
            onInspect={async () => { try { setReviewed({ skill, text: await cmd.skillRead(skill.location, skill.id) }); } catch (e) { toast("error", String(e)); } }}
            onCheckUpdate={async () => {
              setLoading(true); setReviewed(null); setPreview(null);
              try { const [remote, local] = await Promise.all([cmd.skillUpdatePreview(skill.location, skill.id), cmd.skillRead(skill.location, skill.id)]); setPreview(remote); setReviewed({ skill, text: local }); setLocation(skill.location as "app" | "workspace"); }
              catch (e) { toast("error", String(e)); }
              finally { setLoading(false); }
            }}
            onUninstall={async () => { if (!(await ask(`Uninstall ${skill.name}?`, "This removes its installed folder, including any edits inside it.", true, "Uninstall"))) return; try { await cmd.skillUninstall(skill.location, skill.id); setReviewed(null); await refresh(); bumpComposerSkills(); } catch (e) { toast("error", String(e)); } }}
            onEdit={skill.origin === "local" ? () => setEditor({ open: true, skill }) : undefined}
            inspectedText={reviewed?.skill.id === skill.id && !preview ? reviewed.text : null}
          />
        ))}
        <button class="ghost inline-icon-button" onClick={() => { setState({ settingsOpen: false, view: "marketplace" }); }}><Icon name="arrow-up-right" size={14} /> More skill sources in Marketplace</button>
      </div>
    </div>
    <SkillEditorDialog
      open={editor.open}
      skill={editor.skill}
      onClose={() => setEditor({ open: false, skill: null })}
      onSaved={() => { bumpComposerSkills(); void refresh(); }}
    />
    <SkillAuthorDialog
      open={authoringOpen}
      providers={authoringProviders}
      mode={s.sessionMode}
      settings={s.settings}
      adapters={s.adapters}
      onClose={() => setAuthoringOpen(false)}
      onCreated={() => { bumpComposerSkills(); void refresh(); }}
    />
    {confirm && (
      <ConfirmDialog
        open
        title={confirm.title}
        message={confirm.message}
        danger={confirm.danger}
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
    </>
  );
}

export default SkillsPanel;
