#!/usr/bin/env node
/* The desktop app never forgets a token whose session it could not end. */
import assert from "node:assert/strict";
import { test } from "node:test";

import {
  PENDING_END_KEY,
  endDesktopSession,
  resumePendingEnd,
  storageFlag,
} from "../src/lib/desktop-session-end.ts";

function world({ failures = 0, pending = false } = {}) {
  const state = { token: "tok", calls: 0, slept: [], pending };
  const deps = {
    signOut: async () => {
      state.calls++;
      if (state.calls <= failures) throw new Error("offline");
      state.token = null; // the server answered: the client forgets the token
    },
    sleep: async (ms) => {
      state.slept.push(ms);
    },
    flag: { get: () => state.pending, set: (on) => (state.pending = on) },
  };
  return { state, deps };
}

test("a sign-out the server answers ends the session and forgets the token", async () => {
  const { state, deps } = world();
  assert.equal(await endDesktopSession(deps), "ended");
  assert.deepEqual([state.token, state.calls, state.pending], [null, 1, false]);
});

test("an unreachable server is tried again, a bounded number of times", async () => {
  const twice = world({ failures: 2 });
  assert.equal(await endDesktopSession(twice.deps), "ended");
  assert.deepEqual([twice.state.token, twice.state.calls], [null, 3]);
  assert.deepEqual(twice.state.slept, [500, 1500]);

  const never = world({ failures: 99 });
  assert.equal(await endDesktopSession(never.deps), "pending");
  // The token is kept, marked to be ended; nothing more is tried now.
  assert.deepEqual([never.state.token, never.state.calls, never.state.pending], ["tok", 3, true]);
  assert.deepEqual(never.state.slept, [500, 1500]);
});

test("the next launch ends a session left waiting, once the server answers", async () => {
  const offline = world({ failures: 99, pending: true });
  assert.equal(await resumePendingEnd(offline.deps), "pending");
  assert.deepEqual(
    [offline.state.token, offline.state.calls, offline.state.pending],
    ["tok", 1, true],
  );

  const back = world({ pending: true });
  assert.equal(await resumePendingEnd(back.deps), "ended");
  assert.deepEqual([back.state.token, back.state.pending], [null, false]);

  const nothing = world();
  assert.equal(await resumePendingEnd(nothing.deps), "none");
  assert.equal(nothing.state.calls, 0);
  assert.equal(nothing.state.token, "tok");
});

test("the flag holds no secret and survives blocked storage", () => {
  const items = new Map();
  const flag = storageFlag(() => ({
    getItem: (k) => items.get(k) ?? null,
    setItem: (k, v) => items.set(k, v),
    removeItem: (k) => items.delete(k),
  }));
  assert.equal(flag.get(), false);
  flag.set(true);
  assert.deepEqual([...items], [[PENDING_END_KEY, "1"]]);
  assert.equal(flag.get(), true);
  flag.set(false);
  assert.equal(items.size, 0);
  const blocked = storageFlag(() => {
    throw new Error("blocked");
  });
  assert.equal(blocked.get(), false);
  blocked.set(true);
});
