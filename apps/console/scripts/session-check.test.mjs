import assert from "node:assert/strict";
import { test } from "node:test";

import { announceSignedOut, onPeerSignedOut, startupSession } from "../src/lib/session-check.ts";

const deps = (over = {}) => {
  const calls = { check: 0, announced: 0, slept: [] };
  return {
    calls,
    d: {
      check: async () => {
        calls.check++;
        return true;
      },
      peers: { ask: async () => null, announce: () => void calls.announced++ },
      sleep: async (ms) => void calls.slept.push(ms),
      random: () => 0.5,
      ...over,
    },
  };
};

test("a fresh answer from another tab skips the request", async () => {
  const { d, calls } = deps({ peers: { ask: async () => true, announce: () => {} } });
  assert.equal(await startupSession(d), true);
  assert.equal(calls.check, 0);
});

test("a valid session is announced to the other tabs", async () => {
  const { d, calls } = deps();
  assert.equal(await startupSession(d), true);
  assert.equal(calls.announced, 1);
});

test("no session is not shared", async () => {
  const { d, calls } = deps({ check: async () => false });
  assert.equal(await startupSession(d), false);
  assert.equal(calls.announced, 0);
});

test("a failing check is retried with back-off, then succeeds", async () => {
  let n = 0;
  const { d, calls } = deps({
    check: async () => {
      if (++n < 3) throw new Error("429");
      return false;
    },
  });
  assert.equal(await startupSession(d), false);
  assert.equal(n, 3);
  assert.equal(calls.slept.length, 3); // start jitter + two back-offs
  assert.ok(calls.slept[2] > calls.slept[1]);
});

test("every attempt failing assumes signed in so `me` decides", async () => {
  const { d } = deps({
    check: async () => {
      throw new Error("down");
    },
  });
  assert.equal(await startupSession(d), true);
});

test("a sign-out in one tab makes the other tabs re-check (CXF-002)", async () => {
  let rechecks = 0;
  const off = onPeerSignedOut(() => void rechecks++);
  announceSignedOut();
  await new Promise((r) => setTimeout(r, 50));
  off();
  assert.equal(rechecks, 1);
});
