import assert from "node:assert/strict";
import { test } from "node:test";

import { endSession, SESSION_KEY } from "../session.function.ts";

/** A tiny query cache: keys → data, with the two calls the sign-out uses. */
function cache(initial: [readonly unknown[], unknown][]) {
  const entries = new Map(initial.map(([k, v]) => [JSON.stringify(k), { queryKey: k, data: v }]));
  const calls: string[] = [];
  return {
    entries,
    calls,
    setQueryData(key: readonly unknown[], data: null) {
      calls.push("set");
      entries.set(JSON.stringify(key), { queryKey: key, data });
    },
    removeQueries({ predicate }: { predicate: (q: { queryKey: readonly unknown[] }) => boolean }) {
      calls.push("remove");
      for (const [k, q] of entries) if (predicate(q)) entries.delete(k);
    },
  };
}

test("every sign-out: the server ends it, the cache forgets it, then the page goes to the sign-in", async () => {
  const c = cache([
    [SESSION_KEY, { user: "op" }],
    [["support", "session"], { operator: true }],
  ]);
  const order: string[] = [];
  const out = await endSession({
    signOut: async () => {
      order.push("server");
    },
    cache: c,
    toSignIn: () => order.push(`to sign-in (cached: ${c.entries.size})`),
  });
  assert.equal(out, "ended");
  // The cache is cleared BEFORE the page moves, so the sign-in never shows the old answer.
  assert.deepEqual(order, ["server", "to sign-in (cached: 1)"]);
  assert.equal(c.entries.get(JSON.stringify(SESSION_KEY))!.data, null);
});

test("a session the server says is already gone ends the same way", async () => {
  for (const err of [{ code: "unauthenticated" }, { status: 401 }]) {
    const c = cache([[SESSION_KEY, { user: "op" }]]);
    let moved = false;
    const out = await endSession({
      signOut: async () => {
        throw err;
      },
      cache: c,
      toSignIn: () => {
        moved = true;
      },
    });
    assert.equal(out, "ended");
    assert.equal(moved, true);
    assert.equal(c.entries.get(JSON.stringify(SESSION_KEY))!.data, null);
  }
});

test("offline or a server error: nothing is forgotten and the page stays (the session may be live)", async () => {
  const c = cache([[SESSION_KEY, { user: "op" }]]);
  let moved = false;
  const boom = new TypeError("Failed to fetch");
  const out = await endSession({
    signOut: async () => {
      throw boom;
    },
    cache: c,
    toSignIn: () => {
      moved = true;
    },
  });
  assert.deepEqual(out, { failed: boom });
  assert.equal(moved, false);
  assert.deepEqual(c.calls, []);
});
