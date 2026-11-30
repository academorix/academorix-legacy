import assert from "node:assert/strict";
import { test } from "node:test";

import { failureLines, nameList, summariseTeamEdit, type TeamEditResult } from "../bulk-outcome";

const results: TeamEditResult[] = [
  { teamId: "t1", outcome: "updated", reason: null },
  { teamId: "t2", outcome: "unchanged", reason: null },
  { teamId: "t3", outcome: "refused", reason: "The team is archived" },
  { teamId: "t4", outcome: "not_found", reason: null },
  { teamId: "t5", outcome: "refused", reason: null },
  { teamId: "t6", outcome: "updated", reason: null },
];
const names = new Map([
  ["t3", "U10 Girls"],
  ["t4", "U12 Boys"],
]);

test("counts changed and already-set teams, and lists the ones not changed", () => {
  const s = summariseTeamEdit(results, (id) => names.get(id));
  assert.equal(s.updated, 2);
  assert.equal(s.unchanged, 1);
  assert.deepEqual(
    s.failed.map((f) => [f.teamId, f.name, f.kind]),
    [
      ["t3", "U10 Girls", "refused"],
      ["t4", "U12 Boys", "notFound"],
      ["t5", null, "refused"],
    ],
  );
});

test("failure lines say the outcome in our words, never the server's reason or a raw id", () => {
  const { failed } = summariseTeamEdit(results, (id) => names.get(id));
  assert.deepEqual(
    failureLines(failed, {
      notFound: "Not found",
      refused: "Not changed",
      unknownTeam: "A team",
      line: (team, reason) => `${team} / ${reason}`,
    }),
    ["U10 Girls / Not changed", "U12 Boys / Not found", "A team / Not changed"],
  );
});

test("an empty answer is all zeros", () => {
  assert.deepEqual(
    summariseTeamEdit([], () => undefined),
    { updated: 0, unchanged: 0, failed: [] },
  );
});

test("a confirm names the first few and counts the rest", () => {
  assert.deepEqual(nameList(["A", "B"]), { names: ["A", "B"], more: 0 });
  assert.deepEqual(nameList(["A", "B", "C", "D", "E"]), { names: ["A", "B", "C"], more: 2 });
  assert.deepEqual(nameList(["A", "B", "C"], 2), { names: ["A", "B"], more: 1 });
});
