// Academorix file contract:
// Purpose: auth.get_token FAILS CLOSED: whatever the launch's settle came to (refused keychain write, hung network at the
//          10 s bound, a dropped marker the keychain kept, an unreadable marker), a token marked "to be ended" is never
//          handed to the page; a fresh sign-in (auth.set_token) clears the marker and the count and its token reads back.
// Boundary: the real sessionKeychain, end-session, pending-end, sign-out-call and auth bridge, wired by sessionWiring
//           the way main.ts wires them, over a memory keyring, a fake network and a memory data folder; Electron is
//           never loaded.
// Runtime: node --test.
// Governing contract: functions/session-wiring.function.ts; CTO desktop launch fix r2 (29 Nov, ACA-1201).

import assert from "node:assert/strict";
import { test } from "node:test";

import { authBridges } from "../../bridges/auth.bridge.ts";
import type { BridgeContext } from "../../bridges/bridge.kind.ts";
import { ENDING_ACCOUNT, TOKEN_ACCOUNT } from "../../constants/keychain.constant.ts";
import { ENDING_CLEARED, sessionKeychain, type SecretEntry } from "../keychain.function.ts";
import {
  MAX_SETTLE_FAILURES,
  openThenSettle,
  parseFailures,
  SETTLE_FAILURES_FILE,
  SETTLE_TIMEOUT_MS,
} from "../pending-end.function.ts";
import { sessionWiring } from "../session-wiring.function.ts";
import { callDesktopSignOut, type FetchLike } from "../sign-out-call.function.ts";
import type { DataFilePort } from "../shell-state.function.ts";

const SERVICE = "app.academorix.desktop.test";
const OLD_TOKEN = "fake-old-token-0123456789abcdef";
const NEW_TOKEN = "fake-new-token-fedcba9876543210";
const TOKEN_ID = `${SERVICE}/${TOKEN_ACCOUNT}`;
const ENDING_ID = `${SERVICE}/${ENDING_ACCOUNT}`;
const MAIN: BridgeContext = { window: "main" };

interface Refusals {
  /** The keychain refuses every delete. */
  delete?: boolean;
  /** The keychain refuses every write. */
  write?: boolean;
  /** The marker entry can't be read. */
  readMarker?: boolean;
}

/** One computer: the keychain, the data folder and the network outlive a launch; everything else is per launch. */
function computer(opts: { network: "ok" | "hung"; marked?: boolean; refuse?: Refusals }) {
  const refuse: Refusals = opts.refuse ?? {};
  const keyring = new Map<string, string>([[TOKEN_ID, OLD_TOKEN]]);
  if (opts.marked ?? true) keyring.set(ENDING_ID, "1");
  const disk = new Map<string, string>();
  const files: DataFilePort = {
    read: async (name) => disk.get(name) ?? null,
    write: async (name, text) => {
      disk.set(name, text);
    },
    remove: async (name) => {
      disk.delete(name);
    },
  };
  const calls: string[] = [];
  const warnings: string[] = [];
  const entry = (service: string, account: string): SecretEntry => {
    const id = `${service}/${account}`;
    return {
      getPassword: async () => {
        if (refuse.readMarker && id === ENDING_ID) throw new Error(`locked ${id}`);
        return keyring.get(id) ?? null;
      },
      setPassword: async (v) => {
        if (refuse.write) throw new Error(`denied ${id}`);
        keyring.set(id, v);
      },
      deleteCredential: async () => {
        if (refuse.delete) throw new Error(`denied ${id}`);
        return keyring.delete(id);
      },
    };
  };
  const fetchFn: FetchLike = (url) => {
    calls.push(url);
    if (opts.network === "hung") return new Promise(() => {});
    return Promise.resolve({ status: 200, json: async () => ({}) });
  };

  /** One launch, wired as main.ts wires it; `wait` is the bound's timer (by default it never runs out). */
  function launch(wait: (ms: number) => Promise<void> = () => new Promise(() => {})) {
    const auth = sessionWiring({
      keychain: sessionKeychain(SERVICE, entry),
      callSignOut: (token) => callDesktopSignOut(fetchFn, "https://api.test.invalid", token),
      files,
      wait,
      sleep: async () => {},
      warn: (message) => warnings.push(message),
    });
    const bridges = new Map(
      authBridges({ ...auth, onSignedOut: () => undefined }).map((b) => [b.key, b]),
    );
    const call = (key: string, input?: unknown) => {
      const b = bridges.get(key);
      if (!b) throw new Error(`no ${key}`);
      return b.run(input, MAIN);
    };
    const outcome = openThenSettle(() => undefined, auth.pending);
    return { outcome, call };
  }

  return { keyring, disk, calls, warnings, launch };
}

/** Every warning is a fixed text: no token, no keychain id, no error message. */
function assertValueFree(warnings: readonly string[]): void {
  for (const w of warnings) {
    assert.match(w, /^desktop: /);
    assert.ok(!w.includes(OLD_TOKEN) && !w.includes(NEW_TOKEN), "a warning carries a token");
    assert.ok(!w.includes(SERVICE), "a warning carries a keychain id");
    assert.ok(!w.includes("denied") && !w.includes("locked"), "a warning carries an error message");
  }
}

test("fail closed: a refused keychain write fails the settle, and get_token answers null for the marked token", async () => {
  const pc = computer({ network: "ok", refuse: { write: true, delete: true } });
  const run = pc.launch();
  assert.equal(await run.outcome, "failed");
  // The marked token is still in the keychain, yet the page never gets it.
  assert.equal(pc.keyring.get(TOKEN_ID), OLD_TOKEN);
  assert.equal(pc.keyring.get(ENDING_ID), "1");
  assert.equal(await run.call("auth.get_token"), null);
  assertValueFree(pc.warnings);
});

test("fail closed: a hung network times out at the 10 s bound, and get_token answers null", async () => {
  const pc = computer({ network: "hung" });
  const asked: number[] = [];
  const run = pc.launch((ms) => {
    asked.push(ms);
    return Promise.resolve();
  });
  assert.equal(await run.call("auth.get_token"), null);
  assert.equal(await run.outcome, "timeout");
  assert.deepEqual(asked, [SETTLE_TIMEOUT_MS]);
  assert.equal(SETTLE_TIMEOUT_MS, 10_000);
  assert.equal(pc.keyring.get(TOKEN_ID), OLD_TOKEN);
  assert.equal(parseFailures(pc.disk.get(SETTLE_FAILURES_FILE) ?? null), 1);
  assertValueFree(pc.warnings);
});

test("fail closed: a dropped marker the keychain kept (dropped, then skipped) never hands the token over", async () => {
  const pc = computer({ network: "ok", refuse: { delete: true } });
  pc.disk.set(SETTLE_FAILURES_FILE, JSON.stringify({ failed: MAX_SETTLE_FAILURES - 1 }));
  const dropped = pc.launch();
  assert.equal(await dropped.outcome, "dropped");
  assert.equal(pc.keyring.get(ENDING_ID), "1");
  assert.equal(await dropped.call("auth.get_token"), null);
  const skipped = pc.launch();
  assert.equal(await skipped.outcome, "skipped");
  assert.equal(await skipped.call("auth.get_token"), null);
  assert.equal(pc.keyring.get(TOKEN_ID), OLD_TOKEN);
  assertValueFree(pc.warnings);
});

test("fail closed: a marker that can't be read counts as held, and get_token answers null", async () => {
  const pc = computer({ network: "ok", refuse: { readMarker: true } });
  const run = pc.launch();
  await run.outcome;
  assert.equal(await run.call("auth.get_token"), null);
  assertValueFree(pc.warnings);
});

test("open for a fresh sign-in: set_token after a kept marker clears it and the count, and the new token reads back", async () => {
  const pc = computer({ network: "ok", refuse: { delete: true } });
  pc.disk.set(SETTLE_FAILURES_FILE, JSON.stringify({ failed: MAX_SETTLE_FAILURES }));
  const run = pc.launch();
  assert.equal(await run.outcome, "skipped");
  assert.equal(await run.call("auth.get_token"), null);
  assert.equal(await run.call("auth.set_token", { token: NEW_TOKEN }), null);
  assert.equal(await run.call("auth.get_token"), NEW_TOKEN);
  // The keychain kept the entry, so its value was overwritten with the cleared one; the count is gone.
  assert.equal(pc.keyring.get(ENDING_ID), ENDING_CLEARED);
  assert.equal(pc.disk.has(SETTLE_FAILURES_FILE), false);
  // The next launch has nothing to settle and still hands the new token over, with no server call.
  const callsBefore = pc.calls.length;
  const next = pc.launch();
  assert.equal(await next.outcome, "none");
  assert.equal(await next.call("auth.get_token"), NEW_TOKEN);
  assert.equal(pc.calls.length, callsBefore);
  assertValueFree(pc.warnings);
});

test("a refused write of the new token leaves the old one marked: set_token rejects and get_token stays null", async () => {
  const pc = computer({ network: "ok", refuse: { write: true } });
  const run = pc.launch();
  assert.equal(await run.outcome, "failed");
  await assert.rejects(run.call("auth.set_token", { token: NEW_TOKEN }));
  assert.equal(pc.keyring.get(ENDING_ID), "1");
  assert.equal(await run.call("auth.get_token"), null);
});

test("nothing marked: the token is handed over after the settle, with no server call", async () => {
  const pc = computer({ network: "ok", marked: false });
  const run = pc.launch();
  assert.equal(await run.call("auth.get_token"), OLD_TOKEN);
  assert.equal(await run.outcome, "none");
  assert.deepEqual(pc.calls, []);
});
