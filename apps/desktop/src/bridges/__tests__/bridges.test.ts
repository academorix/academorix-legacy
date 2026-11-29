// Academorix file contract:
// Purpose: the bridge contract at run time: every key has its windows and a parser, inputs are checked, the dispatch admits
//          before it runs and refuses a missing, extra or out-of-step bridge; auth and launcher bridges do what they say.
// Boundary: tests over fakes (keychain, launcher, IPC); Electron is never loaded.
// Runtime: node --test.
// Governing contract: bridges/*.bridge.ts, bridges/generated/*; README "The bridge".

import assert from "node:assert/strict";
import { test } from "node:test";

import type { EndResult } from "../../functions/end-session.function.ts";
import type { SessionKeychain } from "../../functions/keychain.function.ts";
import { LAUNCHER_OFF } from "../../functions/today-model.function.ts";
import type { TodayModel } from "../../types/today.type.ts";
import { authBridges } from "../auth.bridge.ts";
import {
  BridgeInputError,
  defineBridge,
  type BridgeContext,
  type RegisteredBridge,
} from "../bridge.kind.ts";
import { BRIDGE_KEYS, BRIDGE_WINDOWS, DESKTOP_EVENTS } from "../generated/allow-list.constant.ts";
import { registerBridges } from "../generated/dispatch.function.ts";
import { launcherBridges } from "../launcher.bridge.ts";

const MAIN: BridgeContext = { window: "main" };

function fakeKeychain() {
  const state: { token: string | null; ending: boolean } = { token: null, ending: false };
  const keychain: SessionKeychain = {
    token: {
      get: async () => state.token,
      set: async (t) => {
        state.token = t;
      },
    },
    ending: {
      get: async () => state.ending,
      set: async (on) => {
        state.ending = on;
      },
    },
    clear: async () => {
      state.token = null;
      state.ending = false;
    },
  };
  return { state, keychain };
}

function all() {
  const k = fakeKeychain();
  const log: string[] = [];
  const ended: EndResult = { outcome: "wiped", cause: "network" };
  const models: TodayModel[] = [];
  const bridges: RegisteredBridge[] = [
    ...authBridges({
      keychain: k.keychain,
      endSession: async () => ended,
      settle: async () => ({ outcome: "none" }),
      onSignedOut: () => log.push("signed-out"),
    }),
    ...launcherBridges({
      setToday: (m) => {
        models.push(m);
        return { shortcut: m.enabled };
      },
    }),
  ];
  const byKey = new Map(bridges.map((b) => [b.key, b]));
  const call = (key: string, input?: unknown) => {
    const b = byKey.get(key);
    if (!b) throw new Error(`no ${key}`);
    return b.run(input, MAIN);
  };
  return { k, log, models, bridges, call };
}

test("the declared bridges are exactly the allow-list, each with its windows", () => {
  const { bridges } = all();
  assert.deepEqual(bridges.map((b) => b.key).sort(), [...BRIDGE_KEYS]);
  const allowed = new Map<string, readonly string[]>(Object.entries(BRIDGE_WINDOWS));
  for (const b of bridges) assert.deepEqual([...b.windows], [...(allowed.get(b.key) ?? [])], b.key);
  assert.deepEqual(Object.keys(DESKTOP_EVENTS).sort(), ["desktop:navigate", "desktop:palette"]);
});

test("the token goes in and out of the keychain; a bad token or any input to a no-input key is refused", async () => {
  const w = all();
  assert.equal(await w.call("auth.get_token"), null);
  await w.call("auth.set_token", { token: "fake-token-abc" });
  assert.equal(await w.call("auth.get_token"), "fake-token-abc");
  await assert.rejects(w.call("auth.set_token", { token: "a\nb" }), BridgeInputError);
  await assert.rejects(w.call("auth.set_token", "fake-token-abc"), BridgeInputError);
  await assert.rejects(w.call("auth.get_token", { sneak: 1 }), BridgeInputError);
  await w.call("auth.clear_token");
  assert.equal(w.k.state.token, null);
  assert.deepEqual(w.log, ["signed-out"]);
});

test("sign-out answers the rule's result and always drops the launcher; settle drops it only after an end", async () => {
  const w = all();
  assert.deepEqual(await w.call("auth.sign_out"), { outcome: "wiped", cause: "network" });
  assert.deepEqual(await w.call("auth.settle"), { outcome: "none" });
  assert.deepEqual(w.log, ["signed-out"]);
});

test("the launcher takes a checked model only", async () => {
  const w = all();
  assert.deepEqual(await w.call("launcher.set_today", { enabled: false }), { shortcut: false });
  assert.equal(w.models[0], LAUNCHER_OFF);
  await assert.rejects(
    w.call("launcher.set_today", { enabled: true, sections: [] }),
    BridgeInputError,
  );
  assert.equal(w.models.length, 1);
});

test("the dispatch admits every call before the bridge runs, and refuses the rest", async () => {
  const w = all();
  const handlers = new Map<string, (event: string, input: unknown) => Promise<unknown>>();
  const refused: string[] = [];
  registerBridges<string>(
    { handle: (channel, listener) => handlers.set(channel, listener) },
    w.bridges,
    (event) => (event === "ours" ? MAIN : null),
    (key) => refused.push(key),
  );
  assert.deepEqual(
    [...handlers.keys()].sort(),
    BRIDGE_KEYS.map((k) => `bridge:${k}`),
  );
  const getToken = handlers.get("bridge:auth.get_token");
  assert.ok(getToken);
  assert.equal(await getToken("ours", null), null);
  await assert.rejects(getToken("someone-else", null), /refused/);
  assert.deepEqual(refused, ["auth.get_token"]);
});

test("a missing, extra or out-of-step bridge stops the app at start-up", () => {
  const w = all();
  const ipc = { handle: () => undefined };
  const admit = () => MAIN;
  const refuse = () => undefined;
  assert.throws(() => registerBridges(ipc, w.bridges.slice(1), admit, refuse), /has no handler/);
  const extra = defineBridge({
    key: "files.save",
    windows: ["main"],
    parse: () => null,
    handle: () => null,
  });
  assert.throws(
    () => registerBridges(ipc, [...w.bridges, extra], admit, refuse),
    /not in the allow-list/,
  );
  const first = w.bridges[0];
  assert.ok(first);
  const drift: RegisteredBridge = { key: first.key, windows: [], run: first.run };
  assert.throws(
    () => registerBridges(ipc, [drift, ...w.bridges.slice(1)], admit, refuse),
    /out of step/,
  );
});
