import assert from "node:assert/strict";
import { test } from "node:test";

import { startupSession, startupSessionState } from "../../src/functions/session-check.function.ts";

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

test("a refused check (429) is asked once, not three times, and the state is unknown", async () => {
  let n = 0;
  const { d, calls } = deps({
    check: async () => {
      n++;
      throw new Error("429");
    },
    stop: () => true,
  });
  assert.equal(await startupSessionState(d), "unknown");
  assert.equal(n, 1);
  assert.equal(calls.slept.length, 1); // the start jitter only: no back-off, no retry
  assert.equal(
    await startupSession(
      deps({
        check: async () => {
          throw new Error("429");
        },
        stop: () => true,
      }).d,
    ),
    true,
  );
});

test("other failures are still retried when `stop` says no", async () => {
  let n = 0;
  const { d } = deps({
    check: async () => {
      n++;
      throw new Error("down");
    },
    stop: () => false,
  });
  assert.equal(await startupSessionState(d), "unknown");
  assert.equal(n, 3);
});

test("the state tells a real answer from an assumed one", async () => {
  assert.equal(await startupSessionState(deps().d), "signed_in");
  assert.equal(await startupSessionState(deps({ check: async () => false }).d), "signed_out");
  assert.equal(
    await startupSessionState(deps({ peers: { ask: async () => true, announce: () => {} } }).d),
    "signed_in",
  );
});
