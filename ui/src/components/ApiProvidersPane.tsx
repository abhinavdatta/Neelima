// API providers: official hosted endpoints (OpenAI, Anthropic, Gemini,
// DeepSeek, NVIDIA, OpenRouter or a custom OpenAI-compatible service). The
// browser never holds a saved key: every command below returns a redacted view
// and the Rust core performs the HTTPS request.
import { useEffect, useState } from "preact/hooks";
import { setState, toast } from "../store";
import { cmd } from "../tauri";
import { Combobox, ConfirmDialog } from "./ui";
import { modelMapFromSlug, modelSlug, withModeSlug, type ModelMap } from "../modelRef";
import { modelTags } from "../modelCapabilities";

interface ApiProviderView {
  id: string;
  kind: string;
  name: string;
  base_url?: string | null;
  /** Per-mode selection keyed "coding"/"study" — the shape Rust persists. */
  models?: ModelMap | null;
  /** Legacy single-model field from older server payloads; read-only fallback. */
  model?: string | null;
  max_tokens?: number | null;
  timeout_secs?: number | null;
  has_key: boolean;
}

interface CatalogEntry {
  slug: string;
  name: string;
  kind: string;
  base_url: string;
  key_hint: string;
}

interface ListResponse {
  providers: ApiProviderView[];
  catalog: CatalogEntry[];
  default: string | null;
  storage_error?: string | null;
}

interface Probe {
  status: string;
  message: string;
  models: string[];
  http_status?: number | null;
}

const emptyForm = { name: "", baseUrl: "", model: "", key: "" };

/** Loaded model ids plus the capability tags inferred from their names. */
function taggedModelOptions(values: string[]) {
  return values.map((value) => ({ value, tags: modelTags(value).map((tag) => tag.label) }));
}

export function ApiProvidersPane({ disabled, mode = "coding" }: { disabled: boolean; mode?: "coding" | "study" }) {
  const [data, setData] = useState<ListResponse | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [adding, setAdding] = useState<CatalogEntry | null>(null);
  const [form, setForm] = useState(emptyForm);
  const [models, setModels] = useState<Record<string, string[]>>({});
  const [status, setStatus] = useState<Record<string, { level: "ok" | "warn" | "error"; text: string }>>({});
  const [modelEdits, setModelEdits] = useState<Record<string, string>>({});
  const [modelReveal, setModelReveal] = useState<Record<string, number>>({});
  const [endpointEdits, setEndpointEdits] = useState<Record<string, string>>({});
  const [keyEditor, setKeyEditor] = useState<string | null>(null);
  const [keyDraft, setKeyDraft] = useState("");
  const [removing, setRemoving] = useState<ApiProviderView | null>(null);
  // Result of "Test connection" in the add form. It belongs to the draft, not
  // to a saved provider, so it is cleared whenever the form is opened again.
  const [draftProbe, setDraftProbe] = useState<{ level: "warn" | "ok" | "error"; text: string } | null>(null);
  const [draftModels, setDraftModels] = useState<string[]>([]);
  const [testing, setTesting] = useState(false);
  // C: the prefilled form is the baseline for "unsaved" — a fresh add form is
  // not dirty until the user actually types something.
  const [formBaseline, setFormBaseline] = useState(emptyForm);
  const [discardAsk, setDiscardAsk] = useState(false);
  const draftDirty =
    adding !== null &&
    (form.name !== formBaseline.name ||
      form.baseUrl !== formBaseline.baseUrl ||
      form.model !== formBaseline.model ||
      form.key !== formBaseline.key);

  const load = async () => {
    try {
      const result = await cmd.apiProvidersList();
      setData(result);
      setLoadError(null);
    } catch (error) {
      setLoadError(String(error));
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const syncStore = async () => {
    try {
      const [settings, providers] = await Promise.all([cmd.settingsGet(), cmd.providersList()]);
      setState({ settings, providers });
    } catch {
      // The saved provider list is what matters; a stale chip label is not
      // worth failing the operation the user just completed.
    }
  };

  const refresh = async () => {
    await load();
    await syncStore();
  };

  const startAdd = (entry: CatalogEntry) => {
    if (disabled) return;
    setDraftProbe(null);
    setDraftModels([]);
    setAdding(entry);
    const initial = {
      name: entry.kind === "custom" ? "" : entry.name,
      baseUrl: entry.base_url,
      model: "",
      key: "",
    };
    setForm(initial);
    setFormBaseline(initial);
  };

  const saveProvider = async (config: any, key: string | null) => {
    if (disabled) return null;
    setBusy(config.id || "add");
    try {
      const result = await cmd.apiProviderSave(config, key || null);
      if (result.key_cleared) {
        toast("warn", "The saved API key was cleared because the endpoint changed. Enter a key for the new endpoint.");
      }
      toast("success", `${config.name || "Provider"} saved.`);
      setAdding(null);
      setForm(emptyForm);
      await refresh();
      if (result.provider?.has_key && !result.key_cleared) {
        void validate(result.provider, false);
      }
      return result.provider as ApiProviderView;
    } catch (error) {
      toast("error", `API provider was not saved: ${String(error)}`);
      return null;
    } finally {
      setBusy(null);
    }
  };

  const addProvider = async () => {
    if (!adding) return;
    const name = form.name.trim();
    if (!name) {
      toast("warn", "Give this provider a name.");
      return;
    }
    if (adding.kind === "custom" && !form.baseUrl.trim()) {
      toast("warn", "A custom provider needs its HTTPS base URL, for example https://api.example.com/v1.");
      return;
    }
    await saveProvider(
      {
        id: "",
        kind: adding.kind,
        name,
        base_url: adding.kind === "custom" ? form.baseUrl.trim() : adding.base_url,
        models: modelMapFromSlug(form.model),
        max_tokens: null,
        timeout_secs: null,
      },
      form.key,
    );
  };

  /** Probe the unsaved form so a key can be checked before it is stored. */
  const testDraft = async () => {
    if (!adding) return;
    const key = form.key.trim();
    if (!key) {
      toast("warn", "Enter the API key you want to test.");
      return;
    }
    if (adding.kind === "custom" && !form.baseUrl.trim()) {
      toast("warn", "A custom provider needs its HTTPS base URL before it can be tested.");
      return;
    }
    setTesting(true);
    setDraftProbe({ level: "warn", text: "Contacting the provider…" });
    try {
      const result: Probe = await cmd.apiProviderTest(
        {
          id: "",
          kind: adding.kind,
          name: form.name.trim() || "Connection test",
          base_url: adding.kind === "custom" ? form.baseUrl.trim() : adding.base_url,
          models: modelMapFromSlug(form.model),
          max_tokens: null,
          timeout_secs: null,
        },
        key,
      );
      const suffix = result.http_status ? ` (HTTP ${result.http_status})` : "";
      setDraftProbe({
        level: result.status === "connected" ? "ok" : "error",
        text: `${result.message}${suffix}${result.models?.length ? ` ${result.models.length} model(s) listed.` : ""}`,
      });
      if (result.models?.length) {
        setDraftModels(result.models);
        if (!form.model.trim()) setForm((current) => ({ ...current, model: result.models[0] }));
      }
      toast(result.status === "connected" ? "success" : "warn", result.message);
    } catch (error) {
      setDraftProbe({ level: "error", text: String(error) });
      toast("error", String(error));
    } finally {
      setTesting(false);
    }
  };

  const validate = async (provider: ApiProviderView, notify = true) => {
    setBusy(provider.id);
    setStatus((current) => ({ ...current, [provider.id]: { level: "warn", text: "Checking credentials…" } }));
    try {
      const result: Probe = await cmd.apiProviderValidate(provider.id);
      const suffix = result.http_status ? ` (HTTP ${result.http_status})` : "";
      setStatus((current) => ({
        ...current,
        [provider.id]: {
          level: result.status === "connected" ? "ok" : "error",
          text: `${result.message}${suffix}`,
        },
      }));
      if (result.models?.length) {
        setModels((current) => ({ ...current, [provider.id]: result.models }));
      }
      if (notify) toast(result.status === "connected" ? "success" : "warn", `${provider.name}: ${result.message}`);
      await load();
    } catch (error) {
      setStatus((current) => ({ ...current, [provider.id]: { level: "error", text: String(error) } }));
      if (notify) toast("error", `${provider.name}: ${String(error)}`);
    } finally {
      setBusy(null);
    }
  };

  const loadModels = async (provider: ApiProviderView) => {
    setBusy(provider.id);
    try {
      const list = await cmd.apiProviderModels(provider.id);
      setModels((current) => ({ ...current, [provider.id]: list }));
      if (list.length) setModelReveal((current) => ({ ...current, [provider.id]: (current[provider.id] ?? 0) + 1 }));
      setStatus((current) => ({
        ...current,
        [provider.id]: {
          level: "ok",
          text: list.length ? `${list.length} model(s) available.` : "Connected, but no models were listed.",
        },
      }));
      toast("success", `${provider.name}: ${list.length} model(s) found.`);
    } catch (error) {
      setStatus((current) => ({ ...current, [provider.id]: { level: "error", text: String(error) } }));
      toast("error", `${provider.name}: ${String(error)}`);
    } finally {
      setBusy(null);
    }
  };

  const saveModel = async (provider: ApiProviderView) => {
    const shown = modelSlug(provider, mode);
    const next = (modelEdits[provider.id] ?? shown).trim();
    if (next === shown) return;
    const saved = await saveProvider(
      {
        id: provider.id,
        kind: provider.kind,
        name: provider.name,
        base_url: provider.base_url,
        models: withModeSlug(provider, mode, next),
        max_tokens: provider.max_tokens ?? null,
        timeout_secs: provider.timeout_secs ?? null,
      },
      null,
    );
    if (saved) {
      setModelEdits((current) => {
        const copy = { ...current };
        delete copy[provider.id];
        return copy;
      });
    }
  };

  const saveEndpoint = async (provider: ApiProviderView) => {
    const next = (endpointEdits[provider.id] ?? provider.base_url ?? "").trim();
    if (!next || next === (provider.base_url ?? "")) return;
    if (!/^https:\/\//i.test(next)) {
      toast("warn", "The endpoint must use HTTPS.");
      return;
    }
    const saved = await saveProvider(
      {
        id: provider.id,
        kind: provider.kind,
        name: provider.name,
        base_url: next,
        models: provider.models ?? modelMapFromSlug(modelSlug(provider, mode)),
        max_tokens: provider.max_tokens ?? null,
        timeout_secs: provider.timeout_secs ?? null,
      },
      null,
    );
    if (saved) {
      setEndpointEdits((current) => {
        const copy = { ...current };
        delete copy[provider.id];
        return copy;
      });
    }
  };

  const saveKey = async (provider: ApiProviderView) => {
    const key = keyDraft.trim();
    if (!key) {
      toast("warn", "Enter the new API key first.");
      return;
    }
    const saved = await saveProvider(
      {
        id: provider.id,
        kind: provider.kind,
        name: provider.name,
        base_url: provider.base_url,
        models: provider.models ?? modelMapFromSlug(modelSlug(provider, mode)),
        max_tokens: provider.max_tokens ?? null,
        timeout_secs: provider.timeout_secs ?? null,
      },
      key,
    );
    if (saved) {
      setKeyEditor(null);
      setKeyDraft("");
    }
  };

  const makeDefault = async (provider: ApiProviderView | null) => {
    try {
      await cmd.apiProviderSetDefault(provider?.id ?? null);
      await refresh();
      if (provider) setState({ providerSelected: `api:${provider.id}` });
      toast("success", provider ? `${provider.name} will be used for new tasks.` : "Default API provider cleared.");
    } catch (error) {
      toast("error", `Could not change the default provider: ${String(error)}`);
    }
  };

  const removeProvider = async (provider: ApiProviderView) => {
    setBusy(provider.id);
    try {
      const result = await cmd.apiProviderRemove(provider.id);
      toast(
        result.key_removed ? "success" : "warn",
        result.key_removed
          ? `${provider.name} and its saved key were removed.`
          : `${provider.name} was removed, but its encrypted key entry could not be deleted.`,
      );
      await refresh();
    } catch (error) {
      toast("error", `Could not remove ${provider.name}: ${String(error)}`);
    } finally {
      setBusy(null);
      setRemoving(null);
    }
  };

  const statusFor = (provider: ApiProviderView) => {
    const explicit = status[provider.id];
    if (explicit) return explicit;
    if (!provider.has_key) return { level: "warn" as const, text: "API key required." };
    if (!modelSlug(provider, mode)) return { level: "warn" as const, text: "Choose a model." };
    return { level: "warn" as const, text: "Not checked yet." };
  };

  return (
    <section class="api-providers">
      <h3>API providers</h3>
      <p class="dim">
        Official provider APIs, called by Neelima's Rust core. Keys are sealed with Windows DPAPI and never written to
        settings.json, shown again, or returned to this screen. Usage and cost are not exposed by these APIs, so
        Neelima does not estimate them. A custom provider’s endpoint can be edited here; changing it clears the key saved for
        the old host. Catalog endpoints stay fixed so a key is never redirected.
      </p>
      {disabled ? (
        <p class="api-note" role="status">
          Save or cancel your other Settings changes before editing API providers.
        </p>
      ) : null}
      {loadError ? (
        <div class="api-status error" role="alert">
          <span>Could not load API providers: {loadError} — check that the Neelima data folder is readable, then retry.</span>{" "}
          <button type="button" class="ghost" onClick={() => void load()}>Retry</button>
        </div>
      ) : null}
      {data?.storage_error ? (
        <p class="api-status error" role="alert">
          The encrypted credential file could not be read: {data.storage_error} Saved keys stay sealed — check the file permissions or restart Neelima, then retry.
        </p>
      ) : null}

      {data?.providers.length ? (
        <div class="settings-group-head"><h4>Configured</h4><span class="dim">{data.providers.length} endpoint(s)</span></div>
      ) : null}
      {data?.providers.map((provider) => {
        const view = statusFor(provider);
        const isDefault = data.default === provider.id;
        const shown = modelSlug(provider, mode);
        const available = taggedModelOptions(models[provider.id] ?? (shown ? [shown] : []));
        return (
          <div class="settings-group api-provider" key={provider.id}>
            <div class="settings-group-head">
              <h4>{provider.name} {isDefault ? <small class="api-default">default</small> : null}</h4>
              <span class={`api-status ${view.level}`} role="status">{view.text}</span>
            </div>
            <div class="field-row">
              <span>Endpoint</span>
              {provider.kind === "custom" ? (
                <div class="field-controls">
                  <input
                    class="grow"
                    aria-label={`${provider.name} endpoint`}
                    placeholder="https://api.example.com/v1"
                    value={endpointEdits[provider.id] ?? provider.base_url ?? ""}
                    disabled={disabled || busy === provider.id}
                    onInput={(event: any) => setEndpointEdits((current) => ({ ...current, [provider.id]: event.currentTarget.value }))}
                    onKeyDown={(event: KeyboardEvent) => { if (event.key === "Enter") void saveEndpoint(provider); }}
                  />
                  <button
                    class="ghost"
                    disabled={disabled || busy === provider.id || (endpointEdits[provider.id] ?? provider.base_url ?? "") === (provider.base_url ?? "")}
                    title="Changing the endpoint clears the saved API key"
                    onClick={() => void saveEndpoint(provider)}
                  >Save endpoint</button>
                </div>
              ) : (
                <div class="field-controls">
                  <span class="dim api-endpoint" title={provider.base_url ?? undefined}>{provider.base_url}</span>
                  <small class="dim">Fixed by this provider</small>
                </div>
              )}
            </div>
            <div class="field-row">
              <span>Model</span>
              <div class="field-controls">
                <Combobox
                  class="grow"
                  ariaLabel={`${provider.name} model`}
                  placeholder="Load models or type a model id"
                  value={modelEdits[provider.id] ?? shown}
                  options={available}
                  disabled={disabled || busy === provider.id}
                  emptyLabel="Use Load models to list models from this provider."
                  openSignal={modelReveal[provider.id]}
                  onChange={(value) => setModelEdits((current) => ({ ...current, [provider.id]: value }))}
                  onEnter={() => void saveModel(provider)}
                />
                <button class="ghost" disabled={disabled || busy === provider.id || (modelEdits[provider.id] ?? shown) === shown} onClick={() => void saveModel(provider)}>Save model</button>
              </div>
            </div>
            <div class="field-row">
              <span>API key</span>
              <div class="field-controls">
                <span class="dim">{provider.has_key ? "Saved (encrypted)" : "Not saved"}</span>
                <button class="ghost" disabled={disabled || busy === provider.id} onClick={() => { setKeyEditor(provider.id); setKeyDraft(""); }}>{provider.has_key ? "Replace key" : "Add key"}</button>
                <button class="ghost" disabled={disabled || busy === provider.id || !provider.has_key} onClick={() => void validate(provider)} title="Send a small request to the provider with the saved key">Test connection</button>
                <button class="ghost" disabled={disabled || busy === provider.id || !provider.has_key} onClick={() => void loadModels(provider)}>Load models</button>
              </div>
            </div>
            {keyEditor === provider.id ? (
              <div class="field-row">
                <span>New key</span>
                <div class="field-controls">
                  <input
                    class="grow"
                    type="password"
                    autocomplete="new-password"
                    aria-label={`${provider.name} new API key`}
                    placeholder="Paste the new key (encrypted, never shown again)"
                    value={keyDraft}
                    onInput={(event: any) => setKeyDraft(event.currentTarget.value)}
                    onKeyDown={(event: KeyboardEvent) => { if (event.key === "Enter") void saveKey(provider); }}
                  />
                  <button class="btn-ok" disabled={disabled || busy === provider.id || !keyDraft.trim()} onClick={() => void saveKey(provider)}>Save key</button>
                  <button class="ghost" disabled={busy === provider.id} onClick={() => { setKeyEditor(null); setKeyDraft(""); }}>Cancel</button>
                </div>
              </div>
            ) : null}
            <div class="field-row">
              <span>Use for new tasks</span>
              <div class="field-controls">
                {isDefault
                  ? <><span class="api-default">Default</span><button class="ghost" disabled={disabled} onClick={() => void makeDefault(null)}>Clear</button></>
                  : <button class="ghost" disabled={disabled || busy === provider.id} onClick={() => void makeDefault(provider)}>Make default</button>}
                <div class="danger-actions">
                  <button class="ghost danger" disabled={disabled || busy === provider.id} onClick={() => setRemoving(provider)}>Remove</button>
                </div>
              </div>
            </div>
          </div>
        );
      })}

      {!adding ? (
        <>
          <div class="settings-group-head settings-group-head-split"><h4>Add an API provider</h4></div>
          <div class="preset-row">
            {(data?.catalog ?? []).map((entry) => (
              <button
                key={entry.slug}
                class="preset"
                disabled={disabled}
                title={entry.kind === "custom" ? "Custom HTTPS endpoint" : entry.base_url}
                onClick={() => startAdd(entry)}
              >
                <b>{entry.name}</b><span class="dim">{entry.kind === "custom" ? "HTTPS endpoint" : entry.base_url.replace(/^https:\/\//, "")}</span>
              </button>
            ))}
          </div>
          <p class="dim">API access is separate from a website sign-in. Provider terms, quotas, billing and abuse rules still apply to API use.</p>
        </>
      ) : (
        <div class="add-form api-add">
          <div class="settings-group-head"><h4>Add {adding.name}</h4><span class="dim">{adding.kind}</span></div>
          <div class="field-row">
            <span>Name</span>
            <input aria-label="API provider name" placeholder="e.g. OpenAI work key" value={form.name} onInput={(event: any) => setForm({ ...form, name: event.currentTarget.value })} />
          </div>
          {adding.kind === "custom" ? (
            <div class="field-row">
              <span>Base URL</span>
              <input class="grow" aria-label="Custom API base URL" placeholder="https://api.example.com/v1" value={form.baseUrl} onInput={(event: any) => setForm({ ...form, baseUrl: event.currentTarget.value })} />
            </div>
          ) : (
            <div class="field-row">
              <span>Endpoint</span>
              <span class="dim">{adding.base_url}</span>
            </div>
          )}
          <div class="field-row">
            <span>Model</span>
            <Combobox
              ariaLabel="API model"
              placeholder="Model id (can be set after saving)"
              value={form.model}
              options={taggedModelOptions(draftModels)}
              emptyLabel="Test the connection to list models."
              onChange={(value) => setForm((current) => ({ ...current, model: value }))}
            />
          </div>
          <div class="field-row">
            <span>API key</span>
            <input
              class="grow"
              type="password"
              autocomplete="new-password"
              aria-label="API key"
              placeholder={adding.key_hint}
              value={form.key}
              onInput={(event: any) => setForm({ ...form, key: event.currentTarget.value })}
            />
          </div>
          <p class="dim">Make sure this is an official API key for the selected provider. It is encrypted before it touches disk and cannot be read back by the UI.</p>
          {draftProbe ? (
            <p class={`api-status ${draftProbe.level}`} role="status">{draftProbe.text}</p>
          ) : null}
          <div class="row-item">
            <button class="btn-ok" disabled={busy !== null || disabled} onClick={() => void addProvider()}>{busy ? "Saving…" : "Save provider"}</button>
            <button
              class="ghost"
              disabled={busy !== null || disabled || testing || !form.key.trim()}
              title="Check this key without saving it"
              onClick={() => void testDraft()}
            >{testing ? "Testing…" : "Test connection"}</button>
            <button class="ghost" disabled={busy !== null || testing} onClick={() => { if (draftDirty) { setDiscardAsk(true); return; } setAdding(null); setForm(emptyForm); setDraftProbe(null); setDraftModels([]); }}>Cancel</button>
          </div>
        </div>
      )}

      {removing ? (
        <ConfirmDialog
          open
          title={`Remove ${removing.name}?`}
          message={`Remove ${removing.name} and delete its encrypted API key? New tasks will no longer be able to use it.`}
          danger
          confirmLabel="Remove"
          onConfirm={() => {
            void removeProvider(removing);
            return true;
          }}
          onCancel={() => setRemoving(null)}
        />
      ) : null}
      {discardAsk ? (
        <ConfirmDialog
          open
          title="Discard this provider setup?"
          message="The name, endpoint, model or key you typed has not been saved. Discarding clears the form; your saved providers are not changed."
          danger
          confirmLabel="Discard draft"
          cancelLabel="Keep editing"
          onConfirm={() => {
            setAdding(null);
            setForm(emptyForm);
            setDraftProbe(null);
            setDraftModels([]);
            return true;
          }}
          onCancel={() => setDiscardAsk(false)}
        />
      ) : null}
    </section>
  );
}

export default ApiProvidersPane;
