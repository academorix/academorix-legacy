import assert from "node:assert/strict";
import { test } from "node:test";

import { endSessionCache, SESSION_KEY } from "../session.function.ts";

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

test("sign-out: the session entry becomes signed-out and stays; everything else is dropped", () => {
  const c = cache([
    [SESSION_KEY, { user: "op" }],
    [["support", "session"], { operator: true }],
    [
      ["support", "operator", "tenants"],
      [1, 2],
    ],
    [["ops", "identity", "extra"], "not the session key"],
  ]);
  endSessionCache(c);
  // The shell's observer needs an entry to react to: written first, never removed.
  assert.deepEqual(c.calls, ["set", "remove"]);
  assert.deepEqual([...c.entries.keys()], [JSON.stringify(SESSION_KEY)]);
  assert.equal(c.entries.get(JSON.stringify(SESSION_KEY))!.data, null);
});

test("sign-out with nothing cached still leaves a signed-out session entry", () => {
  const c = cache([]);
  endSessionCache(c);
  assert.equal(c.entries.get(JSON.stringify(SESSION_KEY))!.data, null);
});
