// Academorix file contract:
// Purpose: desk hardware's token read fails closed while a sign-out is marked (the u5 sign-out rule under the desk):
//          a marked or unreadable marker gives no token, so the Ops switch reader answers every device off and never
//          asks the server; a cleared marker (a fresh sign-in) gives the token back.
// Boundary: fakes over the real sessionKeychain and academySwitchReader; no network, no keychain.
// Runtime: node --test.
// Governing contract: ACA-2792 (Ops switch fails closed); CTO launch fix r2 (a marked token is never used).

import assert from "node:assert/strict";
import { test } from "node:test";

import {
  ENDING_CLEARED,
  ENDING_SET,
  sessionKeychain,
} from "../../../functions/keychain.function.ts";
import { academySwitchReader } from "../academy-switch-reader.function.ts";
import { deskSessionToken } from "../desk-session-token.function.ts";

/** An in-memory keychain entry store; `broken` accounts throw on every call. */
function fakeEntries() {
  const values = new Map<string, string>();
  const broken = new Set<string>();
  const factory = (service: string, account: string) => {
    const key = `${service}/${account}`;
    const guard = () => {
      if (broken.has(account)) throw new Error("keychain refused");
    };
    return {
      getPassword: async () => {
        guard();
        return values.get(key) ?? null;
      },
      setPassword: async (password: string) => {
        guard();
        values.set(key, password);
      },
      deleteCredential: async () => {
        guard();
        return values.delete(key);
      },
    };
  };
  return { values, broken, factory };
}

const SERVICE = "app.academorix.desktop.test";

function setup() {
  const entries = fakeEntries();
  const keychain = sessionKeychain(SERVICE, entries.factory);
  const asked: string[] = [];
  const reader = academySwitchReader({
    readToken: deskSessionToken(keychain),
    fetchConfig: async (token) => {
      asked.push(token);
      return {
        status: 200,
        json: async () => ({
          flags: { status: "ok", values: { "peripherals.receiptPrinter": true } },
        }),
      };
    },
    now: () => 0,
  });
  return { entries, keychain, reader, asked };
}

test("a session with no marker reads the switches with its token", async () => {
  const { keychain, reader, asked } = setup();
  await keychain.token.set("fake-token-1");
  assert.equal(await deskSessionToken(keychain)(), "fake-token-1");
  const switches = await reader.read();
  assert.equal(switches.receiptPrinter, true);
  assert.deepEqual(asked, ["fake-token-1"]);
});

test("while a sign-out is marked there is no token: every device off and the server is never asked", async () => {
  const { keychain, reader, asked } = setup();
  await keychain.token.set("fake-token-1");
  await keychain.ending.set(true);
  assert.equal(await deskSessionToken(keychain)(), null);
  assert.deepEqual(await reader.read(), {});
  assert.deepEqual(asked, []);
});

test("a marker that can't be read counts as marked (fails closed)", async () => {
  const { entries, keychain, reader, asked } = setup();
  await keychain.token.set("fake-token-1");
  entries.broken.add("session-ending");
  assert.equal(await deskSessionToken(keychain)(), null);
  assert.deepEqual(await reader.read(), {});
  assert.deepEqual(asked, []);
});

test("a kept answer is not reused once a sign-out is marked", async () => {
  const { keychain, reader, asked } = setup();
  await keychain.token.set("fake-token-1");
  assert.equal((await reader.read()).receiptPrinter, true);
  await keychain.ending.set(true);
  assert.deepEqual(await reader.read(), {});
  assert.deepEqual(asked, ["fake-token-1"]);
});

test("a fresh sign-in's cleared marker (deleted or overwritten with the cleared value) gives the token back", async () => {
  const { entries, keychain } = setup();
  await keychain.token.set("fake-token-2");
  entries.values.set(`${SERVICE}/session-ending`, ENDING_SET);
  assert.equal(await deskSessionToken(keychain)(), null);
  entries.values.set(`${SERVICE}/session-ending`, ENDING_CLEARED);
  assert.equal(await deskSessionToken(keychain)(), "fake-token-2");
  await keychain.ending.unmark();
  assert.equal(await deskSessionToken(keychain)(), "fake-token-2");
});

test("no token in the keychain is no token, marker or not", async () => {
  const { keychain } = setup();
  assert.equal(await deskSessionToken(keychain)(), null);
  await keychain.ending.set(true);
  assert.equal(await deskSessionToken(keychain)(), null);
});
