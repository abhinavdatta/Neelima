'use strict';
// Localization Phase 6 — extension language integration contract tests:
// the localized popup dictionary is complete for every language, the
// language.get bridge call reaches the native host and caches its policy,
// disconnection falls back to the cached policy marked stale, and the
// assistance toggle stays an extension-local preference (never an app write).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { webcrypto } = require('node:crypto');

const HERE = __dirname;
const EXT = path.join(HERE, '..');

function loadI18n() {
  const context = vm.createContext({ navigator: { language: 'en-US' }, globalThis: {} });
  context.globalThis = context;
  const src = fs.readFileSync(path.join(EXT, 'i18n.js'), 'utf8');
  vm.runInContext(src, context);
  return context.NeelimaExtI18n;
}

test('the extension dictionary covers every key in all ten languages', () => {
  const i18n = loadI18n();
  assert.deepEqual([...i18n.LANGUAGES].sort(), ['ar', 'de', 'en', 'es', 'fr', 'hi', 'ja', 'pt', 'ru', 'zh']);
  const strings = i18n.STRINGS;
  const en = Object.keys(strings.en).sort();
  assert.ok(en.length >= 12, 'the English table is non-trivial');
  for (const lang of i18n.LANGUAGES) {
    if (lang === 'en') continue;
    const keys = Object.keys(strings[lang]).sort();
    assert.deepEqual(keys, en, `${lang} covers exactly the English keys`);
    for (const key of en) {
      assert.equal(typeof strings[lang][key], 'string', `${lang}.${key} is a string`);
      assert.ok(strings[lang][key].length > 0, `${lang}.${key} is non-empty`);
    }
  }
});

test('t() resolves by app policy language with browser fallback and English last', () => {
  const i18n = loadI18n();
  assert.equal(i18n.resolveLanguage('de-DE'), 'de');
  assert.equal(i18n.resolveLanguage('zh-CN'), 'zh');
  assert.equal(i18n.resolveLanguage(''), 'en', 'no policy falls back to the browser language');
  assert.equal(i18n.t('languageTitle', 'de-DE'), 'Sprachunterstützung');
  assert.equal(i18n.t('languageTitle', 'xx-XX'), 'Language assistance', 'unknown language falls back to English');
  // Missing key renders the key itself, never undefined.
  assert.equal(i18n.t('no.such.key', 'de'), 'no.such.key');
});

function makeBackground({ nativeReply } = {}) {
  const listeners = { message: null, nativeMessage: null, installed: null };
  const store = {};
  const sentToNative = [];
  const port = {
    onMessage: { addListener(fn) { listeners.nativeMessage = fn; } },
    onDisconnect: { addListener(fn) { listeners.disconnect = fn; } },
    postMessage(request) {
      sentToNative.push(request);
      if (nativeReply) setTimeout(() => listeners.nativeMessage?.({ request_id: request.request_id, ...nativeReply }), 5);
    },
    disconnect() {}
  };
  const chrome = {
    storage: { local: {
      async get(key) { return { [key]: store[key] }; },
      async set(value) { Object.assign(store, value); },
      async remove(key) { delete store[key]; }
    } },
    runtime: {
      connectNative() { return port; },
      getManifest() { return { version: '0.3.0' }; },
      get lastError() { return null; },
      onMessage: { addListener(fn) { listeners.message = fn; } },
      onInstalled: { addListener(fn) { listeners.installed = fn; } }
    },
    permissions: { async contains() { return true; }, async getAll() { return { origins: [] }; } },
    tabs: { async query() { return [{ id: 1, url: 'https://chatgpt.com/' }]; } },
    scripting: { async executeScript() {} }
  };
  const context = vm.createContext({
    chrome, crypto: webcrypto, URL, TextEncoder, Map, Set, Promise, Date, JSON, String, Boolean, Number, Array, Error,
    setTimeout, clearTimeout, console,
    importScripts() {
      vm.runInContext(fs.readFileSync(path.join(EXT, 'protocol.js'), 'utf8'), context);
    }
  });
  vm.runInContext(fs.readFileSync(path.join(EXT, 'background.js'), 'utf8'), context);
  function dispatch(message) {
    return new Promise(resolve => {
      const keepAlive = listeners.message(message, {}, resolve);
      assert.equal(keepAlive, true);
    });
  }
  return { listeners, sentToNative, store, dispatch };
}

const POLICY = {
  language: 'de-DE',
  ai_language: {
    response_mode: 'preferred',
    preferred_response_language: 'fr-FR',
    translate_incoming_prompts: false,
    translate_outgoing_responses: false,
    preserve_original_response: true,
    translation_display: 'original'
  },
  per_message_override: 'composer reply-language menu (desktop side); not settable from the browser'
};

test('language.get reaches the native host and caches the policy', async () => {
  const { sentToNative, store, dispatch } = makeBackground({
    nativeReply: { status: 'ok', result: POLICY }
  });
  const response = await dispatch({ type: 'NEELIMA_GET_LANGUAGE' });
  assert.equal(response.ok, true);
  assert.equal(response.stale, false);
  assert.equal(response.policy.language, 'de-DE');
  assert.equal(response.policy.ai_language.preferred_response_language, 'fr-FR');
  const call = sentToNative.find(r => r.operation === 'language.get');
  assert.ok(call, 'a language.get request was sent');
  assert.equal(call.version, 1);
  assert.equal(typeof call.request_id, 'string');
  const cached = store['neelima.languagePolicy.v1'];
  assert.ok(cached && cached.policy.language === 'de-DE', 'the policy is cached for offline rendering');
});

test('disconnection falls back to the cached policy marked stale', async () => {
  // First: a successful fetch seeds the cache.
  const seeded = makeBackground({ nativeReply: { status: 'ok', result: POLICY } });
  await seeded.dispatch({ type: 'NEELIMA_GET_LANGUAGE' });
  // Second: the native host never answers (no nativeReply).
  const offline = makeBackground();
  offline.store['neelima.languagePolicy.v1'] = { policy: POLICY, at: '2026-12-25T00:00:00.000Z' };
  const response = await offline.dispatch({ type: 'NEELIMA_GET_LANGUAGE' });
  assert.equal(response.ok, true, 'the cached policy still renders');
  assert.equal(response.stale, true, 'the stale flag is honest about the source');
  assert.equal(response.policy.language, 'de-DE');
  assert.ok(response.error.length > 0, 'the transport error is reported');
});

test('language assistance is an extension-local toggle, never an app write', async () => {
  const { sentToNative, store, dispatch } = makeBackground();
  const off = await dispatch({ type: 'NEELIMA_SET_LANGUAGE_ASSISTANCE', enabled: false });
  assert.equal(off.ok, true);
  assert.equal(off.settings.languageAssistance, false);
  const on = await dispatch({ type: 'NEELIMA_SET_LANGUAGE_ASSISTANCE', enabled: true });
  assert.equal(on.settings.languageAssistance, true);
  assert.equal(store['neelima.settings.v1'].languageAssistance, true);
  // No language.set operation exists anywhere: the desktop app stays authoritative.
  assert.ok(!sentToNative.some(r => String(r.operation).startsWith('language.set')), 'no write path to app settings');
  // A fresh getSettings defaults assistance on.
  const fresh = makeBackground();
  const status = await fresh.dispatch({ type: 'NEELIMA_GET_SETTINGS' });
  assert.equal(status.settings.languageAssistance, true);
});
