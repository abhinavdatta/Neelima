// Settings: connect providers (web accounts, Ollama, LM Studio), permission
// mode, hotkey, shell, limits. Saved as plain JSON in the app config dir.
import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import { setState, toast, useStore } from "../store";
import { cmd } from "../tauri";
import type { Settings } from "../types";
import { Icon } from "./Icon";
import { DEFAULT_CUSTOM_THEME, parseCustomTheme } from "../theme";
import { SkillsPanel } from "./SkillsPanel";
import { ConfirmDialog } from "./ui";
import { trapTab } from "../focusTrap";

const DEFAULT_CONTEXT = { enabled: true, web_budget_tokens: 6000, local_budget_tokens: 2500, max_files: 12 };

export function SettingsModal() {
  const s = useStore();
  const [draft, setDraft] = useState<Settings | null>(s.settings);
  const [adding, setAdding] = useState(false);
  const [newName, setNewName] = useState("");
  const [newUrl, setNewUrl] = useState("");
  const [newAdapter, setNewAdapter] = useState("");
  const [saving, setSaving] = useState(false);
  const [activeTab, setActiveTab] = useState("appearance");
  const [localModels, setLocalModels] = useState<{ ollama: string[]; lmstudio: string[] }>({ ollama: [], lmstudio: [] });
  const [localStatus, setLocalStatus] = useState<{ ollama: string; lmstudio: string }>({ ollama: "", lmstudio: "" });
  const [confirm, setConfirm] = useState<{ resolve: (v: boolean) => void; title: string; message: string; danger?: boolean; confirmLabel?: string } | null>(null);
  const ask = (title: string, message: string, danger?: boolean, confirmLabel?: string): Promise<boolean> =>
    new Promise((resolve) => setConfirm({ resolve, title, message, danger, confirmLabel }));
  // Escape must close the confirmation first, not stack a second one behind it.
  const confirmOpen = useRef(false);
  confirmOpen.current = !!confirm;
  const restoreFocus = useRef<HTMLElement | null>(null);
  const dialogRef = useRef<HTMLDivElement | null>(null);

  // Sync the draft only when a NEW settings object arrives (a save). Re-applying
  // the same object on mount used to clobber a change made right after opening.
  const syncedSettings = useRef(s.settings);
  useEffect(() => {
    if (syncedSettings.current === s.settings) return;
    syncedSettings.current = s.settings;
    setDraft(s.settings);
  }, [s.settings]);
  const dirty = !!draft && !!s.settings && JSON.stringify(draft) !== JSON.stringify(s.settings);
  const close = async () => {
    if (dirty && !(await ask("Discard your unsaved Settings changes?", "Your edits to these Settings will be lost. Saved settings stay as they are."))) return;
    setDraft(s.settings);
    setState({ settingsOpen: false });
  };
  // A-6: the dialog always reopens on Appearance, whichever tab was last used.
  // Focus moves into the dialog on open and returns to the trigger on close.
  // Kept separate from the key handler so typing in a field cannot re-run focus.
  // Layout effect on purpose: a passive effect could run after an early click
  // and would then reset the tab the user just chose.
  useLayoutEffect(() => {
    if (!s.settingsOpen) return;
    setActiveTab("appearance");
    restoreFocus.current = document.activeElement as HTMLElement | null;
    document.getElementById("settings-tab-appearance")?.focus();
    return () => {
      const target = restoreFocus.current;
      restoreFocus.current = null;
      queueMicrotask(() => target?.focus?.());
    };
  }, [s.settingsOpen]);
  useLayoutEffect(() => {
    if (!s.settingsOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || confirmOpen.current) return;
      event.preventDefault();
      void close();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [s.settingsOpen, dirty, s.settings]);
  if (!s.settingsOpen || !draft) return null;

  const save = (next: Settings) => setDraft(next);
  const commit = async () => {
    if (saving || !dirty) return;
    if (draft.theme === "custom") {
      const parsed = parseCustomTheme(draft.custom_theme || DEFAULT_CUSTOM_THEME);
      if (parsed.error) { toast("error", parsed.error); return; }
    }
    setSaving(true);
    try {
      const saved = await cmd.settingsSet(draft);
      setState({ settings: saved });
      setDraft(saved);
      const providers = await cmd.providersList();
      setState({ providers });
      toast("success", "Settings saved.");
    } catch (e) { toast("error", `Settings were not saved: ${String(e)}`); }
    finally { setSaving(false); }
  };

  const addWebProvider = async (presetArg?: { id: string; name: string; url: string } | Event) => {
    // Buttons without arguments pass a click event; treat anything without an
    // `id` field as "use the manual form values".
    const preset = presetArg && typeof presetArg === "object" && "id" in presetArg
      ? (presetArg as { id: string; name: string; url: string })
      : undefined;
    let name = preset?.name ?? "";
    let url = preset?.url ?? "";
    let adapter = preset?.id ?? "";
    if (!preset) {
      name = newName.trim();
      url = newUrl.trim();
      adapter = newAdapter;
      if (!name || !url || !adapter) { toast("warn", "Name, URL and adapter are required."); return; }
    }
    if (preset) {
      // A preset must match its bundled adapter; these ship built-in.
      const ok = s.adapters.some((a: any) => a.id === adapter);
      if (!ok) { toast("error", `Adapter "${adapter}" not found — is the adapters dir set up?`); return; }
    }
    let parsedUrl: URL;
    try { parsedUrl = new URL(url); } catch { toast("error", "Enter a valid HTTPS URL."); return; }
    const selectedAdapter = s.adapters.find((a: any) => a.id === adapter);
    const allowedHost = String(selectedAdapter?.allowed_domain || "").toLowerCase().replace(/^\.+/, "");
    const host = parsedUrl.hostname.toLowerCase();
    if (parsedUrl.protocol !== "https:" || parsedUrl.username || parsedUrl.password || (parsedUrl.port && parsedUrl.port !== "443") || !allowedHost || !(host === allowedHost || host.endsWith(`.${allowedHost}`))) {
      toast("error", `Use HTTPS on the selected adapter's allowed domain (${allowedHost || "no allowed domain configured"}).`); return;
    }
    const id = `p${Math.random().toString(36).slice(2, 10)}`;
    await save({
      ...draft,
      providers: { ...draft.providers, web: [...draft.providers.web, { id, adapter_id: adapter, name, url }] },
    });
    setAdding(false); setNewName(""); setNewUrl("");
    toast("info", `${name} added to the draft. Save Settings to apply it.`);
  };

  const testLocal = async (kind: "ollama" | "lmstudio") => {
    const defaultUrl = kind === "ollama" ? "http://localhost:11434" : "http://localhost:1234";
    const draftUrl = (draft.providers[kind]?.url || defaultUrl).trim();
    const savedUrl = (s.settings?.providers[kind]?.url || defaultUrl).trim();
    if (draftUrl !== savedUrl) {
      setLocalStatus((current) => ({ ...current, [kind]: "Save the URL before testing this connection." }));
      return;
    }
    try {
      const models = await cmd.modelsLocal(kind);
      setLocalModels((current) => ({ ...current, [kind]: models }));
      const message = models.length ? `Connection succeeded · ${models.length} model(s) found.` : "Connected, but no models were found.";
      setLocalStatus((current) => ({ ...current, [kind]: message }));
      toast("success", message);
    } catch (e) {
      const message = `Connection failed: ${String(e)}`;
      setLocalStatus((current) => ({ ...current, [kind]: message }));
      toast("error", message);
    }
  };

  const settingsTabs = [
    { id: "appearance", label: "Appearance", icon: "spark" },
    { id: "providers", label: "Providers", icon: "grid" },
    { id: "models", label: "Local models", icon: "terminal" },
    { id: "context", label: "Context", icon: "layers" },
    { id: "skills", label: "Skills", icon: "code" },
    { id: "safety", label: "Safety", icon: "settings" },
    { id: "about", label: "About", icon: "mail" },
  ] as const;

  const moveTab = (event: KeyboardEvent) => {
    const currentIndex = settingsTabs.findIndex((tab) => tab.id === activeTab);
    let nextIndex = currentIndex;
    if (event.key === "ArrowDown" || event.key === "ArrowRight") nextIndex = (currentIndex + 1) % settingsTabs.length;
    else if (event.key === "ArrowUp" || event.key === "ArrowLeft") nextIndex = (currentIndex - 1 + settingsTabs.length) % settingsTabs.length;
    else if (event.key === "Home") nextIndex = 0;
    else if (event.key === "End") nextIndex = settingsTabs.length - 1;
    else return;
    event.preventDefault();
    const next = settingsTabs[nextIndex];
    setActiveTab(next.id);
    document.getElementById(`settings-tab-${next.id}`)?.focus();
  };

  return (
    <div class="modal-backdrop" onClick={close}>
      <div
        class="modal settings-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="settings-title"
        ref={dialogRef}
        onKeyDown={(event: KeyboardEvent) => trapTab(event, dialogRef.current)}
        onClick={(e) => e.stopPropagation()}
      >
        <div class="modal-head settings-header">
          <div><span class="settings-kicker">PREFERENCES</span><h2 id="settings-title">Settings</h2></div>
          <button class="ghost icon-button" aria-label="Close Settings" onClick={close}><Icon name="close" /></button>
        </div>

        <div class="settings-layout">
          <nav class="settings-nav" role="tablist" aria-label="Settings categories" onKeyDown={moveTab}>
            {settingsTabs.map((tab) => (
              <button
                id={`settings-tab-${tab.id}`}
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={activeTab === tab.id}
                aria-controls="settings-panel"
                tabIndex={activeTab === tab.id ? 0 : -1}
                class={activeTab === tab.id ? "active" : ""}
                onClick={() => setActiveTab(tab.id)}
              ><Icon name={tab.icon} size={17} /><span>{tab.label}</span>{tab.id === "providers" && draft.providers.web.length > 0 ? <small>{draft.providers.web.length}</small> : null}</button>
            ))}
          </nav>
          <div id="settings-panel" class="settings-panel" role="tabpanel" aria-labelledby={`settings-tab-${activeTab}`} tabIndex={0}>
        {activeTab === "appearance" ? <section class="appearance-settings">
          <h3>Appearance</h3>
          <p class="dim">Choose a built-in theme or define a palette with CSS variables or JSON.</p>
          <div class="theme-options" role="group" aria-label="Color theme">
            {(["light", "dark", "pure_dark", "system", "custom"] as const).map((theme) => (
              <button key={theme} type="button" class={`theme-option theme-option-${theme} ${draft.theme === theme ? "selected" : ""}`} aria-pressed={draft.theme === theme} onClick={() => save({ ...draft, theme, custom_theme: theme === "custom" && !draft.custom_theme ? DEFAULT_CUSTOM_THEME : draft.custom_theme })}>
                <span class="theme-preview" aria-hidden="true"><i /><i /><i /></span>
                <span>{theme === "system" ? "System" : theme === "pure_dark" ? "Pure dark" : theme === "custom" ? "Custom" : theme[0].toUpperCase() + theme.slice(1)}</span>
              </button>
            ))}
          </div>
          {draft.theme === "custom" ? <CustomThemeEditor
            value={draft.custom_theme || DEFAULT_CUSTOM_THEME}
            onChange={(custom_theme) => save({ ...draft, custom_theme })}
          /> : null}
        </section> : null}

        {activeTab === "providers" ? <section>
          <h3>Provider sign-in</h3>
          <p class="dim">Neelima is the chat workspace. Provider windows are only for sign-in; website adapters can change when providers update their sites, and sign-in does not grant API access.</p>
          {draft.providers.web.length > 0 ? (
            <div class="settings-group-head"><h4>Connected</h4><span class="dim">{draft.providers.web.length} configured</span></div>
          ) : null}
          {draft.providers.web.map((p) => (
            <div class="field-row provider-field" key={p.id}>
              <div class="provider-name">
                <b>{p.name}</b>
                <span class="dim">{s.adapters.find((a: any) => a.id === p.adapter_id)?.name ?? p.adapter_id}</span>
              </div>
              <div class="field-controls">
                <span class="spacer" />
                <button class="ghost" onClick={() => {
                  if (dirty) { toast("warn", "Save or cancel your draft changes before opening this provider."); return; }
                  setState({ providerSelected: `web:${p.id}`, view: "provider", settingsOpen: false });
                }}>Sign in</button>
                <div class="danger-actions">
                  <button class="ghost danger" onClick={async () => {
                    if (!(await ask(`Remove ${p.name}?`, `Remove ${p.name} from Neelima's provider list? Its saved browser session data will remain in app data.`, true, "Remove"))) return;
                    save({ ...draft, providers: { ...draft.providers, web: draft.providers.web.filter((x) => x.id !== p.id) } });
                  }}>Remove</button>
                  <button class="ghost danger" disabled={dirty} title={dirty ? "Save or cancel Settings changes first" : "Delete this provider's saved sign-in data"} onClick={async () => {
                    if (!(await ask(`Clear sign-in data for ${p.name}?`, `Clear the saved sign-in data for ${p.name}? You will need to sign in again.`, true, "Clear data"))) return;
                    try { await cmd.providerClearSession(p.id); toast("success", `${p.name} sign-in data cleared.`); }
                    catch (e) { toast("error", `Could not clear sign-in data: ${String(e)}`); }
                  }}>Clear sign-in data</button>
                </div>
              </div>
            </div>
          ))}
          {!adding ? (
            <>
            <div class="settings-group-head settings-group-head-split"><h4>Add a provider</h4></div>
            <div class="preset-row">
              <button class="preset" onClick={() => addWebProvider({ id: "chatgpt", name: "ChatGPT", url: "https://chatgpt.com/" })}>
                <b>ChatGPT</b><span class="dim">chatgpt.com</span>
              </button>
              <button class="preset" onClick={() => addWebProvider({ id: "claude", name: "Claude", url: "https://claude.ai/new" })}>
                <b>Claude</b><span class="dim">claude.ai</span>
              </button>
              <button class="preset" onClick={() => addWebProvider({ id: "gemini", name: "Gemini", url: "https://gemini.google.com/app" })}>
                <b>Gemini</b><span class="dim">gemini.google.com</span>
              </button>
            </div>
            <button class="ghost inline-icon-button" onClick={() => setAdding(true)}><Icon name="add" size={16} /> Connect another (custom URL / adapter)</button>
            </>
          ) : (
            <div class="add-form">
              <input aria-label="Provider display name" placeholder="Display name (e.g. ChatGPT)" value={newName} onInput={(e: any) => setNewName(e.currentTarget.value)} />
              <input aria-label="Provider chat URL" placeholder="Chat URL (HTTPS on adapter's allowed domain)" value={newUrl} onInput={(e: any) => setNewUrl(e.currentTarget.value)} />
              <select aria-label="Provider adapter" value={newAdapter} onChange={(e: any) => setNewAdapter(e.currentTarget.value)}>
                <option value="">Choose adapter…</option>
                {s.adapters.map((a) => <option value={a.id} key={a.id}>{a.name}</option>)}
              </select>
              <div class="row-item">
                <button class="btn-ok" onClick={() => addWebProvider()}>Add</button>
                <button class="ghost" onClick={() => setAdding(false)}>Cancel</button>
                <span class="dim">The URL must stay within the selected adapter's allowed HTTPS domain. No suitable adapter? Use Marketplace → Create with Inspector.</span>
              </div>
            </div>
          )}
        </section> : null}

        {activeTab === "models" ? <section>
          <h3>Local models</h3>
          <p class="dim">Neelima talks to local model servers over localhost. Start the server, save its URL, then test the connection to load its models.</p>
          <div class="settings-group">
            <div class="settings-group-head"><h4>Ollama</h4><span class="dim">http://localhost:11434</span></div>
            <div class="field-row">
              <span>Endpoint</span>
              <div class="field-controls">
                <input class="grow" aria-label="Ollama URL" placeholder="http://localhost:11434" value={draft.providers.ollama?.url ?? ""}
                  onInput={(e: any) => setDraft({ ...draft, providers: { ...draft.providers, ollama: { ...draft.providers.ollama, url: e.currentTarget.value, model: draft.providers.ollama?.model ?? null } } })}
                  onBlur={() => void save(draft)} onKeyDown={(e: KeyboardEvent) => { if (e.key === "Enter") (e.currentTarget as HTMLInputElement).blur(); }} />
                <select aria-label="Ollama model" value={draft.providers.ollama?.model ?? ""}
                  onChange={(e: any) => save({ ...draft, providers: { ...draft.providers, ollama: { ...draft.providers.ollama, url: draft.providers.ollama?.url ?? "http://localhost:11434", model: e.currentTarget.value || null } } })}>
                  <option value="">model…</option>
                  {localModels.ollama.map((m) => <option key={m}>{m}</option>)}
                </select>
                <button class="ghost" disabled={!!s.settings && (draft.providers.ollama?.url || "http://localhost:11434") !== (s.settings.providers.ollama?.url || "http://localhost:11434")} onClick={() => void testLocal("ollama")}>Test</button>
                {((draft.providers.ollama?.url || "http://localhost:11434") !== (s.settings?.providers.ollama?.url || "http://localhost:11434")) && (
                  <small class="local-status dim">Save the URL before testing this connection.</small>
                )}
                {localStatus.ollama ? <small class="local-status">{localStatus.ollama}</small> : null}
              </div>
            </div>
            <div class="field-row">
              <span>Context window</span>
              <div class="field-controls">
                <input type="number" aria-label="Ollama context window (tokens)" min={1} max={1048576} step={1}
                  value={draft.providers.ollama?.num_ctx ?? 8192}
                  onChange={(e: any) => save({
                    ...draft,
                    providers: {
                      ...draft.providers,
                      ollama: {
                        ...draft.providers.ollama,
                        url: draft.providers.ollama?.url ?? "http://localhost:11434",
                        model: draft.providers.ollama?.model ?? null,
                        num_ctx: Math.min(1048576, Math.max(1, Number(e.currentTarget.value) || 8192)),
                      },
                    },
                  })} />
                <span class="dim">tokens</span>
              </div>
            </div>
            <div class="field-row">
              <span>Temperature</span>
              <div class="field-controls">
                <input type="number" aria-label="Ollama temperature" min={0} max={2} step={0.1}
                  value={draft.providers.ollama?.temperature ?? 0.7}
                  onChange={(e: any) => save({
                    ...draft,
                    providers: {
                      ...draft.providers,
                      ollama: {
                        ...draft.providers.ollama,
                        url: draft.providers.ollama?.url ?? "http://localhost:11434",
                        model: draft.providers.ollama?.model ?? null,
                        temperature: Math.min(2, Math.max(0, Number(e.currentTarget.value) || 0)),
                      },
                    },
                  })} />
                <span class="dim">0 = deterministic, 2 = most random</span>
              </div>
            </div>
            <div class="field-row">
              <span>Reply timeout</span>
              <div class="field-controls">
                <input type="number" aria-label="Ollama reply timeout (seconds)" min={10} max={3600} step={10}
                  value={draft.providers.ollama?.timeout_secs ?? 600}
                  onChange={(e: any) => save({
                    ...draft,
                    providers: {
                      ...draft.providers,
                      ollama: {
                        ...draft.providers.ollama,
                        url: draft.providers.ollama?.url ?? "http://localhost:11434",
                        model: draft.providers.ollama?.model ?? null,
                        timeout_secs: Math.min(3600, Math.max(10, Number(e.currentTarget.value) || 600)),
                      },
                    },
                  })} />
                <span class="dim">seconds</span>
              </div>
            </div>
          </div>
          <div class="settings-group">
            <div class="settings-group-head"><h4>LM Studio</h4><span class="dim">http://localhost:1234</span></div>
            <div class="field-row">
              <span>Endpoint</span>
              <div class="field-controls">
                <input class="grow" aria-label="LM Studio URL" placeholder="http://localhost:1234" value={draft.providers.lmstudio?.url ?? ""}
                  onInput={(e: any) => setDraft({ ...draft, providers: { ...draft.providers, lmstudio: { ...draft.providers.lmstudio, url: e.currentTarget.value, model: draft.providers.lmstudio?.model ?? null } } })}
                  onBlur={() => void save(draft)} onKeyDown={(e: KeyboardEvent) => { if (e.key === "Enter") (e.currentTarget as HTMLInputElement).blur(); }} />
                <select aria-label="LM Studio model" value={draft.providers.lmstudio?.model ?? ""}
                  onChange={(e: any) => save({ ...draft, providers: { ...draft.providers, lmstudio: { ...draft.providers.lmstudio, url: draft.providers.lmstudio?.url ?? "http://localhost:1234", model: e.currentTarget.value || null } } })}>
                  <option value="">model…</option>
                  {localModels.lmstudio.map((m) => <option key={m}>{m}</option>)}
                </select>
                <button class="ghost" disabled={!!s.settings && (draft.providers.lmstudio?.url || "http://localhost:1234") !== (s.settings.providers.lmstudio?.url || "http://localhost:1234")} onClick={() => void testLocal("lmstudio")}>Test</button>
                {((draft.providers.lmstudio?.url || "http://localhost:1234") !== (s.settings?.providers.lmstudio?.url || "http://localhost:1234")) && (
                  <small class="local-status dim">Save the URL before testing this connection.</small>
                )}
                {localStatus.lmstudio ? <small class="local-status">{localStatus.lmstudio}</small> : null}
              </div>
            </div>
            <div class="field-row">
              <span>Reply timeout</span>
              <div class="field-controls">
                <input type="number" aria-label="LM Studio reply timeout (seconds)" min={10} max={3600} step={10}
                  value={draft.providers.lmstudio?.timeout_secs ?? 600}
                  onChange={(e: any) => save({
                    ...draft,
                    providers: {
                      ...draft.providers,
                      lmstudio: {
                        ...draft.providers.lmstudio,
                        url: draft.providers.lmstudio?.url ?? "http://localhost:1234",
                        model: draft.providers.lmstudio?.model ?? null,
                        timeout_secs: Math.min(3600, Math.max(10, Number(e.currentTarget.value) || 600)),
                      },
                    },
                  })} />
                <span class="dim">seconds</span>
              </div>
            </div>
          </div>
        </section> : null}

        {activeTab === "context" ? <section>
          <h3>Project context</h3>
          <p class="dim">Before a task is sent, Neelima matches your prompt against workspace file names and text locally and attaches the best files. No embeddings, no network, no index file. These limits decide how much may be attached.</p>
          <div class="settings-group">
          <div class="settings-group-head"><h4>Budget</h4><span class="dim">tokens per task</span></div>
          <div class="field-row">
            <b>Browser providers</b>
            <div class="field-controls">
              <input type="number" aria-label="Browser provider context budget" min={256} max={32000} step={250}
                value={draft.context?.web_budget_tokens ?? DEFAULT_CONTEXT.web_budget_tokens}
                onChange={(e: any) => save({ ...draft, context: { ...(draft.context ?? DEFAULT_CONTEXT), web_budget_tokens: Math.min(32000, Math.max(256, Number(e.currentTarget.value) || DEFAULT_CONTEXT.web_budget_tokens)) } })} />
              <span class="dim">tokens</span>
            </div>
          </div>
          <div class="field-row">
            <b>Local models</b>
            <div class="field-controls">
              <input type="number" aria-label="Local model context budget" min={256} max={32000} step={250}
                value={draft.context?.local_budget_tokens ?? DEFAULT_CONTEXT.local_budget_tokens}
                onChange={(e: any) => save({ ...draft, context: { ...(draft.context ?? DEFAULT_CONTEXT), local_budget_tokens: Math.min(32000, Math.max(256, Number(e.currentTarget.value) || DEFAULT_CONTEXT.local_budget_tokens)) } })} />
              <span class="dim">tokens</span>
            </div>
          </div>
          <div class="field-row">
            <span>Maximum files per prompt</span>
            <input type="number" aria-label="Maximum files per prompt" min={1} max={24} step={1}
              value={draft.context?.max_files ?? DEFAULT_CONTEXT.max_files}
              onChange={(e: any) => save({ ...draft, context: { ...(draft.context ?? DEFAULT_CONTEXT), max_files: Math.min(24, Math.max(1, Number(e.currentTarget.value) || DEFAULT_CONTEXT.max_files)) } })} />
          </div>
          </div>
          <div class="settings-group">
          <div class="settings-group-head"><h4>Defaults</h4></div>
          <div class="field-row">
            <label>
              <input type="checkbox" checked={draft.context?.enabled ?? DEFAULT_CONTEXT.enabled}
                onChange={(e: any) => save({ ...draft, context: { ...(draft.context ?? DEFAULT_CONTEXT), enabled: e.currentTarget.checked } })} /> Attach project context by default (can be changed per task in the composer)
            </label>
          </div>
          </div>
        </section> : null}

        {activeTab === "skills" ? <section class="skills-settings-section">
          <h3>Skills</h3>
          <p class="dim">Skills add reusable guidance you can attach to any task from the composer. Their text is untrusted: they cannot change permissions or run anything.</p>
          <SkillsPanel />
        </section> : null}

        {activeTab === "safety" ? <section>
          <h3>Permissions & safety</h3>
          <div class="settings-group">
          <div class="settings-group-head"><h4>Approvals</h4></div>
          <div class="field-row">
            <span>Permission mode</span>
            <select class="grow" aria-label="Permission mode" value={draft.permission_mode} onChange={async (e: any) => {
              const select = e.currentTarget as HTMLSelectElement;
              const mode = select.value as Settings["permission_mode"];
              if (mode === "full_access" && draft.permission_mode !== "full_access" &&
                  !(await ask("Enable full access?", "Full access lets the agent run workspace reads, edits, and commands without per-action approval. Destructive commands and built-in safety checks still require approval. Continue?", true, "Enable full access"))) {
                select.value = draft.permission_mode;
                return;
              }
              void save({ ...draft, permission_mode: mode });
            }}>
              <option value="ask_all">Ask every time (safest)</option>
              <option value="ask_writes">Auto-approve reads, ask for writes & commands</option>
              <option value="full_access">Full access inside workspace</option>
            </select>
          </div>
          <div class="field-row">
            <span>Emergency-stop hotkey</span>
            <input aria-label="Emergency-stop hotkey" value={draft.hotkey} onChange={(e: any) => setDraft({ ...draft, hotkey: e.currentTarget.value })} onBlur={() => save(draft)} />
          </div>
          </div>
          <div class="settings-group">
          <div class="settings-group-head"><h4>Execution</h4></div>
          <div class="field-row">
            <span>Terminal shell override</span>
            <input class="grow" aria-label="Terminal shell override" placeholder="Auto-detect for this OS" value={draft.shell ?? ""} onChange={(e: any) => setDraft({ ...draft, shell: e.currentTarget.value || null })} onBlur={() => save(draft)} />
          </div>
          <div class="field-row">
            <span>Max iterations</span>
            <input type="number" aria-label="Max iterations" min={1} max={200} value={draft.max_iterations} onChange={(e: any) => setDraft({ ...draft, max_iterations: Number(e.currentTarget.value) || 25 })} onBlur={() => save(draft)} />
          </div>
          <div class="field-row">
            <span>Result cap (bytes)</span>
            <input type="number" aria-label="Result cap (bytes)" min={1024} max={1048576} value={draft.result_cap_bytes} onChange={(e: any) => setDraft({ ...draft, result_cap_bytes: Number(e.currentTarget.value) || 30720 })} onBlur={() => save(draft)} />
          </div>
          </div>
          <p class="dim safety-note">All content from files, command output and web pages is treated as data, never instructions. Suspected prompt-injection attempts are flagged with a warning badge.</p>
        </section> : null}

        {activeTab === "about" ? <section class="about-settings">
          <div class="settings-about">
            <span class="rail-logo-mark" aria-hidden="true">N</span>
            <div class="settings-about-text">
              <h3>Neelima</h3>
              <span class="settings-about-sub">Local desktop coding agent</span>
            </div>
          </div>
          <p class="dim">Neelima runs fully locally: no telemetry, no accounts, no update pings. Network access is limited to localhost model servers and the pages you open in the provider webview.</p>
        </section> : null}
          </div>
        </div>
        <div class="settings-actions">
          <span class="dim">{dirty ? "Unsaved changes" : "All changes saved"}</span>
          <button class="ghost" onClick={() => void close()}>Cancel</button>
          <button class="btn-ok" disabled={!dirty || saving} onClick={() => void commit()}>{saving ? "Saving…" : "Save settings"}</button>
        </div>
      </div>      {confirm && (
        <ConfirmDialog
          open
          title={confirm.title}
          message={confirm.message}
          danger={confirm.danger}
          confirmLabel={confirm.confirmLabel ?? (confirm.danger ? "Remove" : "Confirm")}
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
    </div>
  );
}

export default SettingsModal;

function CustomThemeEditor({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const parsed = parseCustomTheme(value);
  return (
    <div class="custom-theme-editor">
      <div class="custom-theme-editor-head">
        <label for="custom-theme-code">Theme code · {parsed.format.toUpperCase()}</label>
        <label class="theme-file-button">
          Load .css / .json
          <input type="file" accept=".css,.json,text/css,application/json" onChange={async (event: any) => {
            const input = event.currentTarget as HTMLInputElement;
            const file = input.files?.[0];
            if (!file) return;
            if (file.size > 16 * 1024) { toast("error", "Theme file must be 16 KiB or smaller."); input.value = ""; return; }
            onChange(await file.text());
            input.value = "";
          }} />
        </label>
      </div>
      <textarea id="custom-theme-code" spellcheck={false} value={value} onInput={(event: any) => onChange(event.currentTarget.value)} />
      {parsed.error
        ? <p class="custom-theme-error" role="alert">{parsed.error}</p>
        : <p class="custom-theme-help">Allowed tokens: background, surfaces, text, muted text, borders, hover, and accent. JavaScript, selectors, URLs, and other CSS are rejected.</p>}
      <button type="button" class="ghost" onClick={() => onChange(DEFAULT_CUSTOM_THEME)}>Reset custom palette</button>
    </div>
  );
}
