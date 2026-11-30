#!/usr/bin/env node
/* The desktop app never forgets a token whose session it could not end. */
import assert from "node:assert/strict";
import { test } from "node:test";

import {
  endDesktopSession,
  resumePendingEnd,
  shellFlag,
} from "../../src/functions/desktop-session-end.function.ts";

/** The keychain (token + marker) outlives a run; `run()` is one launch of the app. */
function computer({ pending = false } = {}) {
  const keychain = { token: "tok", pending };
  const run = ({ failures = 0, hang = false } = {}) => {
    const seen = { calls: 0, slept: [], markedAtFirstTry: null };
    const deps = {
      signOut: async () => {
        seen.calls++;
        if (seen.markedAtFirstTry === null) seen.markedAtFirstTry = keychain.pending;
        if (hang) await new Promise(() => {});
        if (seen.calls <= failures) throw new Error("offline");
        keychain.token = null; // the server answered: the client forgets the token
      },
      sleep: async (ms) => {
        seen.slept.push(ms);
      },
      flag: {
        get: async () => keychain.pending,
        set: async (on) => {
          keychain.pending = on;
        },
      },
    };
    return { deps, seen };
  };
  return { keychain, run };
}

test("a sign-out the server answers ends the session, forgets the token and clears the marker", async () => {
  const pc = computer();
  const { deps, seen } = pc.run();
  assert.equal(await endDesktopSession(deps), "ended");
  assert.deepEqual(pc.keychain, { token: null, pending: false });
  assert.equal(seen.calls, 1);
  // The marker was already set when the first try went out.
  assert.equal(seen.markedAtFirstTry, true);
});

test("an unreachable server is tried again, a bounded number of times", async () => {
  const twice = computer();
  const a = twice.run({ failures: 2 });
  assert.equal(await endDesktopSession(a.deps), "ended");
  assert.deepEqual(twice.keychain, { token: null, pending: false });
  assert.deepEqual([a.seen.calls, a.seen.slept], [3, [500, 1500]]);

  const never = computer();
  const b = never.run({ failures: 99 });
  assert.equal(await endDesktopSession(b.deps), "pending");
  // The token is kept, marked to be ended; nothing more is tried now.
  assert.deepEqual(never.keychain, { token: "tok", pending: true });
  assert.deepEqual([b.seen.calls, b.seen.slept], [3, [500, 1500]]);
});

test("the app quits in the middle of a sign-out: the next launch ends that session", async () => {
  const pc = computer();
  // First run: the sign-out is sent and the app is quit before any answer.
  const first = pc.run({ hang: true });
  void endDesktopSession(first.deps);
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(first.seen.calls, 1);
  // Nothing finished, but the marker is already next to the token.
  assert.deepEqual(pc.keychain, { token: "tok", pending: true });

  // Next launch, still offline: the session stays marked and is not used.
  const offline = pc.run({ failures: 99 });
  assert.equal(await resumePendingEnd(offline.deps), "pending");
  assert.deepEqual(pc.keychain, { token: "tok", pending: true });
  assert.equal(offline.seen.calls, 1);

  // A later launch reaches the server: ended, forgotten, unmarked.
  const online = pc.run();
  assert.equal(await resumePendingEnd(online.deps), "ended");
  assert.deepEqual(pc.keychain, { token: null, pending: false });
});

test("a launch with nothing waiting touches nothing", async () => {
  const pc = computer();
  const { deps, seen } = pc.run();
  assert.equal(await resumePendingEnd(deps), "none");
  assert.equal(seen.calls, 0);
  assert.deepEqual(pc.keychain, { token: "tok", pending: false });
});

test("the marker is the shell's (the keychain), never the webview's storage", async () => {
  const calls = [];
  let stored = false;
  const flag = shellFlag(async (cmd, args) => {
    calls.push([cmd, args]);
    if (cmd === "auth_set_ending") stored = args.on;
    return cmd === "auth_is_ending" ? stored : undefined;
  });
  assert.equal(await flag.get(), false);
  await flag.set(true);
  assert.equal(await flag.get(), true);
  await flag.set(false);
  assert.equal(await flag.get(), false);
  assert.deepEqual(
    calls.map((c) => c[0]),
    ["auth_is_ending", "auth_set_ending", "auth_is_ending", "auth_set_ending", "auth_is_ending"],
  );
  assert.deepEqual(calls[1][1], { on: true });
  // A shell that refuses or is absent: nothing waiting, and no throw.
  const absent = shellFlag(async () => undefined);
  assert.equal(await absent.get(), false);
  await absent.set(true);
});
