'use strict';
// Regression guard for the deterministic extension ID.
//
// The native messaging manifest allowlists exactly one origin:
// chrome-extension://<ID>/. For a load-unpacked extension that ID is derived
// from manifest.json's "key" (SHA256 of the DER bytes, first 16 bytes, each
// hex nibble mapped to a..p). Because the key is committed, the ID is stable
// across machines and reloads - the installers rely on this to register the
// host with zero user input. If anyone rotates the key, every manifest and
// registration must be updated; these tests catch that drift.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const REPO_ROOT = path.resolve(__dirname, '..', '..');
const EXT_MANIFEST = path.join(REPO_ROOT, 'browser-extension', 'manifest.json');
const WIN_MANIFEST = path.join(REPO_ROOT, 'native-host', 'manifests', 'windows', 'com.neelima.browser_bridge.json');
const NIX_MANIFEST = path.join(REPO_ROOT, 'native-host', 'manifests', 'linux', 'com.neelima.browser_bridge.json');
const MAC_MANIFEST = path.join(REPO_ROOT, 'native-host', 'manifests', 'macos', 'com.neelima.browser_bridge.json');

// Mirrors scripts/install-bridge.ps1 / install-bridge.sh / packaging logic.
function deriveExtensionId(manifestKeyB64) {
  const der = Buffer.from(manifestKeyB64, 'base64');
  const hash = crypto.createHash('sha256').update(der).digest('hex');
  return hash.slice(0, 32).split('').map((c) => String.fromCharCode(97 + parseInt(c, 16))).join('');
}

test('manifest.json carries a fixed public key', () => {
  const manifest = JSON.parse(fs.readFileSync(EXT_MANIFEST, 'utf8'));
  assert.ok(manifest.key, 'manifest.json must keep its "key" field (it pins the extension ID)');
  const der = Buffer.from(manifest.key, 'base64');
  // SPKI RSA public keys start with the DER header for sha256WithRSA; a
  // truncated/garbled key would decode to something tiny.
  assert.ok(der.length > 200, `key decodes to ${der.length} bytes, expected a real RSA SPKI blob`);
});

test('extension ID derived from the key is the expected 32-char a-p string', () => {
  const manifest = JSON.parse(fs.readFileSync(EXT_MANIFEST, 'utf8'));
  const id = deriveExtensionId(manifest.key);
  assert.match(id, /^[a-p]{32}$/, 'Chrome unpacked IDs are 32 chars from a-p');
  assert.equal(id, 'gcjjbofmdcdfdofapeefmdgkldpibokp',
    'the pinned ID changed - update the Windows manifest and installer docs if intentional');
});

test('windows native-host manifest allowlists exactly the derived ID', () => {
  const manifest = JSON.parse(fs.readFileSync(EXT_MANIFEST, 'utf8'));
  const win = JSON.parse(fs.readFileSync(WIN_MANIFEST, 'utf8'));
  const want = `chrome-extension://${deriveExtensionId(manifest.key)}/`;
  assert.deepEqual(win.allowed_origins, [want],
    'windows manifest allowed_origins drifted from the derived extension ID');
  assert.equal(win.name, 'com.neelima.browser_bridge');
  assert.equal(win.type, 'stdio');
  assert.ok(win.path.endsWith('neelima_native_host.exe'), 'windows manifest must point at the shipped binary name');
});

test('linux/macos manifests stay as <EXTENSION_ID> templates (installers fill them in)', () => {
  for (const file of [NIX_MANIFEST, MAC_MANIFEST]) {
    const m = JSON.parse(fs.readFileSync(file, 'utf8'));
    assert.deepEqual(m.allowed_origins, ['chrome-extension://<EXTENSION_ID>/'],
      `${path.relative(REPO_ROOT, file)} must keep its template placeholder`);
  }
});
