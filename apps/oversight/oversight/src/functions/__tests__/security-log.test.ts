import assert from "node:assert/strict";
import { test } from "node:test";

import { countsOf, dayOf, groupByDay, markOf, whoOf } from "../security-log.function.ts";

test("a refusal or a lock is a problem, a session ended by a rule is an ending, the rest are plain", () => {
  assert.equal(markOf("sign_in.failed"), "problem");
  assert.equal(markOf("sign_in.locked"), "problem");
  assert.equal(markOf("session.ended_by_policy"), "ended");
  assert.equal(markOf("sign_in.succeeded"), null);
  assert.equal(markOf("sso.connection.updated"), null);
});

test("counts: only whole numbers above nothing, in a stable order", () => {
  assert.deepEqual(countsOf(undefined), []);
  assert.deepEqual(countsOf({ leavers: 2, joiners: 1, changed: 0, odd: Number.NaN, half: 1.9 }), [
    { key: "half", n: 1 },
    { key: "joiners", n: 1 },
    { key: "leavers", n: 2 },
  ]);
});

test("who did it: nobody means the provider or the clock, your own id means you", () => {
  assert.deepEqual(whoOf(null, "off_1"), { kind: "system" });
  assert.deepEqual(whoOf({ id: "off_1", role: "chairman" }, "off_1"), { kind: "you" });
  assert.deepEqual(whoOf({ id: "off_2", role: "auditor" }, "off_1"), {
    kind: "official",
    id: "off_2",
    role: "auditor",
  });
  assert.deepEqual(whoOf({ id: "off_3" }, null), { kind: "official", id: "off_3" });
});

test("days keep the server's order and a day's events stay together", () => {
  assert.equal(dayOf("2026-11-16T09:30:00.000Z"), "2026-11-16");
  const groups = groupByDay([
    { at: "2026-11-16T10:00:00Z", id: "a" },
    { at: "2026-11-16T08:00:00Z", id: "b" },
    { at: "2026-11-15T23:00:00Z", id: "c" },
  ]);
  assert.deepEqual(
    groups.map((g) => [g.day, g.items.map((i) => i.id)]),
    [
      ["2026-11-16", ["a", "b"]],
      ["2026-11-15", ["c"]],
    ],
  );
  assert.deepEqual(groupByDay([]), []);
});
