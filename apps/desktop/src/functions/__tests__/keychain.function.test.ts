// Academorix file contract:
// Purpose: the keychain names equal the Tauri shell's (auth.rs), the token is checked, a locked keychain reads as none.
// Boundary: tests over a fake entry factory; no real keychain.
// Runtime: node --test.
// Governing contract: functions/keychain.function.ts; ADR 0013 rule 4.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { ENDING_ACCOUNT, TOKEN_ACCOUNT } from "../../constants/keychain.constant.ts";
import {
  ENDING_CLEARED,
  isTokenShaped,
  sessionKeychain,
  type SecretEntry,
} from "../keychain.function.ts";

function fakeStore(locked = false, refuseDelete = false) {
  const values = new Map<string, string>();
  const opened: string[] = [];
  const entry = (service: string, account: string): SecretEntry => {
    const id = `${service}/${account}`;
    opened.push(id);
    return {
      getPassword: async () => {
        if (locked) throw new Error("locked");
        return values.get(id) ?? null;
      },
      setPassword: async (v) => {
        values.set(id, v);
      },
      deleteCredential: async () => {
        if (refuseDelete) throw new Error("denied");
        return values.delete(id);
      },
    };
  };
  return { values, opened, entry };
}

const TOKEN = "fake-token-0123456789abcdef";

test("the accounts are the Tauri shell's, under the app id", () => {
  assert.equal(TOKEN_ACCOUNT, "session-token");
  assert.equal(ENDING_ACCOUNT, "session-ending");
  const rust = readFileSync(
    new URL("../../../../academorix/console/src-tauri/src/auth.rs", import.meta.url),
    "utf8",
  );
  assert.match(rust, /const ACCOUNT: &str = "session-token";/);
  assert.match(rust, /const ENDING_ACCOUNT: &str = "session-ending";/);
  const s = fakeStore();
  sessionKeychain("app.academorix.console", s.entry);
  assert.deepEqual(s.opened, [
    "app.academorix.console/session-token",
    "app.academorix.console/session-ending",
  ]);
});

test("a token is stored and read back; anything that is not one is refused", async () => {
  const s = fakeStore();
  const k = sessionKeychain("app.test", s.entry);
  assert.equal(await k.token.get(), null);
  await k.token.set(TOKEN);
  assert.equal(await k.token.get(), TOKEN);
  for (const bad of ["", " padded ", "a\nb", "a\\b", "x".repeat(4097)])
    await assert.rejects(k.token.set(bad), /not a session token/);
  assert.equal(isTokenShaped(42), false);
  s.values.set("app.test/session-token", "bad\u0000value");
  assert.equal(await k.token.get(), null);
});

test("the marker is value-free and goes with the token", async () => {
  const s = fakeStore();
  const k = sessionKeychain("app.test", s.entry);
  await k.ending.set(true);
  assert.equal(s.values.get("app.test/session-ending"), "1");
  assert.equal(await k.ending.get(), true);
  await k.ending.set(false);
  assert.equal(await k.ending.get(), false);
  await k.token.set(TOKEN);
  await k.ending.set(true);
  await k.clear();
  assert.equal(s.values.size, 0);
});

test("a locked keychain reads as no token and no marker", async () => {
  const k = sessionKeychain("app.test", fakeStore(true).entry);
  assert.equal(await k.token.get(), null);
  assert.equal(await k.ending.get(), false);
});

test("held fails closed: a marker that is there or can't be read is held; none or the cleared value is not", async () => {
  const s = fakeStore();
  const k = sessionKeychain("app.test", s.entry);
  assert.equal(await k.ending.held(), false);
  await k.ending.set(true);
  assert.equal(await k.ending.held(), true);
  s.values.set("app.test/session-ending", "something else");
  assert.equal(await k.ending.held(), true);
  s.values.set("app.test/session-ending", ENDING_CLEARED);
  assert.equal(await k.ending.held(), false);
  assert.equal(await sessionKeychain("app.test", fakeStore(true).entry).ending.held(), true);
});

test("unmark deletes the marker, or overwrites it with the cleared value when the keychain keeps it", async () => {
  const s = fakeStore();
  const k = sessionKeychain("app.test", s.entry);
  await k.ending.set(true);
  await k.ending.unmark();
  assert.equal(s.values.has("app.test/session-ending"), false);
  const kept = fakeStore(false, true);
  const kk = sessionKeychain("app.test", kept.entry);
  await kk.ending.set(true);
  await kk.ending.unmark();
  assert.equal(kept.values.get("app.test/session-ending"), ENDING_CLEARED);
  assert.equal(await kk.ending.held(), false);
  assert.equal(await kk.ending.get(), false);
});
