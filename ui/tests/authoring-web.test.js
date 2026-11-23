// Phase 3S-4b-3: the pure decisions behind the web authoring UI.
// These have no DOM and no Tauri dependency, so the honesty rules (Coding-only
// policy, provider availability, request correlation, unambiguous outcome
// wording) are tested directly rather than through rendered text.
import test from "node:test";
import assert from "node:assert/strict";
import esbuild from "esbuild";
import { mkdirSync, readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const uiDir = join(here, "..");
const repoDir = join(uiDir, "..");
const outdir = join(repoDir, ".tmp", "3s4b3", "authoring-test");
const outfile = join(outdir, "authoring.cjs");

let mod = null;

async function load() {
  if (mod) return mod;
  mkdirSync(outdir, { recursive: true });
  await esbuild.build({
    entryPoints: [join(uiDir, "src", "authoring.ts")],
    bundle: true,
    format: "cjs",
    platform: "node",
    outfile,
    logLevel: "silent",
  });
  const wrapper = { exports: {} };
  const require = (await import("node:module")).createRequire(outfile);
  new Function("module", "exports", "require", readFileSync(outfile, "utf8"))(
    wrapper,
    wrapper.exports,
    require,
  );
  mod = wrapper.exports;
  return mod;
}

const adapter = (over = {}) => ({
  id: "chatgpt",
  name: "ChatGPT",
  url: "https://chatgpt.com/",
  built_in: true,
  allowed_domain: "chatgpt.com",
  selectors: { input: "#p", send_button: "#s", messages: "#m" },
  input: { kind: "contenteditable" },
  quiet_ms: 900,
  response_timeout_ms: 60000,
  ...over,
});

const webProfile = (over = {}) => ({ id: "p1", adapter_id: "chatgpt", name: "Work chat", ...over });
const settingsWith = (web) => ({
  providers: { web, ollama: null, lmstudio: null },
});

test("web authoring is Coding-only and local/manual stays ungated", async () => {
  const { webAuthoringPolicy } = await load();
  assert.deepEqual(webAuthoringPolicy("coding"), { allowed: true });
  for (const mode of ["study", "none", null, undefined]) {
    const policy = webAuthoringPolicy(mode);
    assert.equal(policy.allowed, false, `mode ${String(mode)} must not allow web authoring`);
    assert.match(policy.reason, /Coding mode only|not known/);
  }
});

test("only HTTPS profiles inside the adapter's allowed domain are offered", async () => {
  const { webProviderOptions } = await load();
  const adapters = [adapter()];
  const options = webProviderOptions(
    settingsWith([
      webProfile({ id: "ok" }),
      webProfile({ id: "sub", url: "https://chat.chatgpt.com/c" }),
      webProfile({ id: "insecure", url: "http://chatgpt.com/" }),
      webProfile({ id: "evil", url: "https://chatgpt.com.evil.test/" }),
      webProfile({ id: "missing", adapter_id: "nope" }),
    ]),
    adapters,
  );
  const byId = Object.fromEntries(options.map((option) => [option.profileId, option]));
  assert.equal(byId.ok.available, true);
  assert.equal(byId.ok.id, "web:ok");
  assert.equal(byId.ok.adapter, "ChatGPT");
  assert.equal(byId.sub.available, true, "a subdomain of the allowed domain is accepted");
  assert.equal(byId.insecure.available, false);
  assert.equal(byId.evil.available, false);
  assert.equal(byId.missing.available, false);
  assert.match(byId.missing.unavailableReason, /not installed/);
  assert.match(byId.evil.unavailableReason, /allowed domain/);
});

test("a profile URL overrides the adapter URL and a missing adapter offers no URL", async () => {
  const { effectiveProviderUrl, webProviderOptions } = await load();
  const adapters = [adapter()];
  assert.equal(effectiveProviderUrl(webProfile(), adapters), "https://chatgpt.com/");
  assert.equal(
    effectiveProviderUrl(webProfile({ url: "https://chatgpt.com/g/custom" }), adapters),
    "https://chatgpt.com/g/custom",
  );
  assert.equal(effectiveProviderUrl(webProfile({ adapter_id: "gone" }), adapters), null);
  const missing = webProviderOptions(settingsWith([webProfile({ adapter_id: "gone" })]), adapters)[0];
  assert.equal(missing.url, "");
  assert.equal(missing.available, false);
});

test("frames are applied only to the current, unsettled request", async () => {
  const { authoringEventDisposition } = await load();
  const frame = { kind: "skill-authoring", request_id: "abc", status: "submitting" };
  assert.equal(authoringEventDisposition(frame, null, false), "buffer");
  assert.equal(authoringEventDisposition(frame, "other", false), "ignore");
  assert.equal(authoringEventDisposition(frame, "abc", false), "apply");
  assert.equal(authoringEventDisposition(frame, "abc", true), "ignore", "one terminal outcome");
  assert.equal(authoringEventDisposition({ ...frame, kind: "other" }, "abc", false), "ignore");
  assert.equal(authoringEventDisposition({ ...frame, request_id: "" }, "abc", false), "ignore");
  assert.equal(authoringEventDisposition({ ...frame, request_id: undefined }, null, false), "ignore");
});

test("silent authoring notifications are recognised by kind and flag", async () => {
  const { isSilentAuthoringNotification, SILENT_PROVIDER_KINDS } = await load();
  for (const kind of SILENT_PROVIDER_KINDS) {
    assert.equal(isSilentAuthoringNotification({ kind, silent: true }), true, kind);
  }
  assert.equal(isSilentAuthoringNotification({ kind: "provider-login-required", silent: false }), false);
  assert.equal(isSilentAuthoringNotification({ kind: "provider-login-required" }), false);
  assert.equal(isSilentAuthoringNotification({ kind: "assistant-partial", silent: true }), false);
  assert.equal(isSilentAuthoringNotification(null), false);
});

test("uncertain outcomes are never presented as success or as 'not sent'", async () => {
  const { describeAuthoringOutcome } = await load();

  const done = describeAuthoringOutcome({ status: "done" });
  assert.equal(done.success, true);
  assert.equal(done.tone, "success");

  const confirmed = describeAuthoringOutcome({ status: "submitted", confirmed: true, provider: "ChatGPT" });
  assert.equal(confirmed.success, false, "a send is not a finished draft");
  assert.equal(confirmed.possiblySent, true);

  const unconfirmed = describeAuthoringOutcome({ status: "submitted", confirmed: false, provider: "ChatGPT" });
  assert.equal(unconfirmed.success, false);
  assert.equal(unconfirmed.possiblySent, true);
  assert.match(unconfirmed.headline, /not confirmed/);
  assert.match(unconfirmed.detail, /will not resend/);

  const timeout = describeAuthoringOutcome({ status: "timed_out" });
  assert.equal(timeout.success, false);
  assert.equal(timeout.possiblySent, true);
  assert.match(timeout.detail, /outcome is unknown/);

  const committed = describeAuthoringOutcome({ status: "cancelled", committed: true, provider: "ChatGPT" });
  assert.equal(committed.success, false);
  assert.equal(committed.possiblySent, true, "a committed cancellation may already have sent");
  assert.match(committed.detail, /may already have reached ChatGPT/);

  const clean = describeAuthoringOutcome({ status: "cancelled", committed: false });
  assert.equal(clean.possiblySent, false);
  assert.match(clean.headline, /before sending/);

  const expired = describeAuthoringOutcome({ status: "expired" });
  assert.equal(expired.possiblySent, false);
  assert.equal(expired.success, false);

  const invalidated = describeAuthoringOutcome({ status: "invalidated", message: "mode changed" });
  assert.equal(invalidated.possiblySent, false);
  assert.equal(invalidated.detail, "mode changed");

  const login = describeAuthoringOutcome({ status: "login_required", provider: "ChatGPT" });
  assert.equal(login.success, false);
  assert.equal(login.possiblySent, false);
  assert.match(login.detail, /Sign in to ChatGPT/);

  const failure = describeAuthoringOutcome({ status: "error", message: "bridge unreachable" });
  assert.equal(failure.success, false);
  assert.equal(failure.tone, "error");
  assert.match(failure.detail, /bridge unreachable/);
  assert.match(failure.detail, /may still have received it/);
});
