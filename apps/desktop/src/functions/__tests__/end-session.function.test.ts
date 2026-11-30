// Academorix file contract:
// Purpose: the CTO's desktop sign-out rule, case by case: unknown, expired, revoked count as ended; a network failure gets
//          one retry, then the token is wiped and the next sign-in goes ahead; nothing is ever left pending.
// Boundary: tests over fake keychain and server ports.
// Runtime: node --test.
// Governing contract: functions/end-session.function.ts; CTO "DESKTOP SIGN-OUT RULE" (28 Nov late).

import assert from "node:assert/strict";
import { test } from "node:test";

import {
  endSession,
  RETRY_DELAY_MS,
  settlePendingEnd,
  type EndDeps,
} from "../end-session.function.ts";
import type { EndAnswer } from "../sign-out-call.function.ts";

function world(answers: EndAnswer[], opts: { token?: string | null; ending?: boolean } = {}) {
  const log: string[] = [];
  let token: string | null = opts.token === undefined ? "fake-token-1" : opts.token;
  let ending = opts.ending ?? false;
  const deps: EndDeps = {
    readToken: async () => token,
    clear: async () => {
      log.push("clear");
      token = null;
      ending = false;
    },
    setEnding: async (on) => {
      log.push(`ending:${on}`);
      ending = on;
    },
    getEnding: async () => ending,
    callSignOut: async (t) => {
      log.push(`call:${t}`);
      const next = answers.shift();
      if (!next) throw new Error("more calls than answers");
      return next;
    },
    sleep: async (ms) => {
      log.push(`sleep:${ms}`);
    },
  };
  return { deps, log, state: () => ({ token, ending }) };
}

test("the server ends it: ended, token and marker gone; the marker was set before the call", async () => {
  const w = world([{ kind: "ended" }]);
  assert.deepEqual(await endSession(w.deps), { outcome: "ended", cause: "signed_out" });
  assert.deepEqual(w.log, ["ending:true", "call:fake-token-1", "clear"]);
  assert.deepEqual(w.state(), { token: null, ending: false });
});

const GONE: readonly ("unknown" | "expired" | "revoked")[] = ["unknown", "expired", "revoked"];
for (const why of GONE) {
  test(`a session the server answers as ${why} counts as ended, with no retry`, async () => {
    const w = world([{ kind: "gone", why }]);
    assert.deepEqual(await endSession(w.deps), { outcome: "ended", cause: why });
    assert.equal(w.log.filter((l) => l.startsWith("call:")).length, 1);
    assert.deepEqual(w.state(), { token: null, ending: false });
  });
}

test("a network failure gets one retry, which ends it", async () => {
  const w = world([{ kind: "network" }, { kind: "ended" }]);
  assert.deepEqual(await endSession(w.deps), { outcome: "ended", cause: "signed_out" });
  assert.deepEqual(w.log, [
    "ending:true",
    "call:fake-token-1",
    `sleep:${RETRY_DELAY_MS}`,
    "call:fake-token-1",
    "clear",
  ]);
});

test("a network failure, then the server says expired: ended", async () => {
  const w = world([{ kind: "network" }, { kind: "gone", why: "expired" }]);
  assert.deepEqual(await endSession(w.deps), { outcome: "ended", cause: "expired" });
});

test("the network fails twice: the token is wiped and the next sign-in proceeds", async () => {
  const w = world([{ kind: "network" }, { kind: "network" }]);
  assert.deepEqual(await endSession(w.deps), { outcome: "wiped", cause: "network" });
  assert.equal(w.log.filter((l) => l.startsWith("call:")).length, 2);
  assert.deepEqual(w.state(), { token: null, ending: false });
  // Nothing waits any more: a new sign-in is never blocked.
  assert.deepEqual(await settlePendingEnd(w.deps), { outcome: "none" });
});

test("the server fails twice: wiped too, and the cause is the server, not the network", async () => {
  const w = world([
    { kind: "server", status: 503 },
    { kind: "server", status: 500 },
  ]);
  assert.deepEqual(await endSession(w.deps), { outcome: "wiped", cause: "server_error" });
});

test("no token: nothing to end, no call", async () => {
  const w = world([], { token: null, ending: true });
  assert.deepEqual(await endSession(w.deps), { outcome: "ended", cause: "no_session" });
  assert.deepEqual(w.log, ["clear"]);
  assert.equal(w.state().ending, false);
});

test("at launch or before a sign-in: nothing marked is none; a marked end always settles", async () => {
  assert.deepEqual(await settlePendingEnd(world([]).deps), { outcome: "none" });
  const offline = world([{ kind: "network" }, { kind: "network" }], { ending: true });
  assert.deepEqual(await settlePendingEnd(offline.deps), { outcome: "wiped", cause: "network" });
  const gone = world([{ kind: "gone", why: "unknown" }], { ending: true });
  assert.deepEqual(await settlePendingEnd(gone.deps), { outcome: "ended", cause: "unknown" });
});
