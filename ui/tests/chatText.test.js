import test from "node:test";
import assert from "node:assert/strict";
import { copyText } from "../src/chatText.ts";

const originalNavigator = Object.getOwnPropertyDescriptor(globalThis, "navigator");

function setClipboard(clipboard) {
  Object.defineProperty(globalThis, "navigator", {
    value: { clipboard },
    configurable: true,
    writable: true,
  });
}

function restoreNavigator() {
  if (originalNavigator) Object.defineProperty(globalThis, "navigator", originalNavigator);
  else delete globalThis.navigator;
}

test("copyText reports success only after a resolved clipboard write", async () => {
  let release;
  let copied = null;
  setClipboard({
    writeText(value) {
      copied = value;
      return new Promise((resolve) => { release = resolve; });
    },
  });
  try {
    const pending = copyText("exact original text");
    assert.equal(copied, "exact original text", "the original text is handed to the clipboard");
    let settled = false;
    pending.then(() => { settled = true; });
    await Promise.resolve();
    assert.equal(settled, false, "success has not been claimed before the promise resolves");
    release();
    assert.deepEqual(await pending, { ok: true });
  } finally {
    restoreNavigator();
  }
});

test("copyText turns a rejected clipboard write into a visible failure", async () => {
  setClipboard({
    async writeText() {
      throw new Error("permission denied");
    },
  });
  try {
    assert.deepEqual(await copyText("x"), { ok: false, error: "permission denied" });
  } finally {
    restoreNavigator();
  }
});

test("copyText fails honestly when clipboard access is unavailable", async () => {
  setClipboard(undefined);
  try {
    const result = await copyText("x");
    assert.equal(result.ok, false);
    assert.match(result.error, /unavailable/i);
  } finally {
    restoreNavigator();
  }
});
