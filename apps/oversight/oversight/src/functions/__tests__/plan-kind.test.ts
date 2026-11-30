import assert from "node:assert/strict";
import { test } from "node:test";

import { academyIsTold, kindAsks, kindNotes, noticeToSend } from "../plan-kind.function.ts";

const rule = (notice: "announced" | "unannounced" | "either", days: number | null, open = false) =>
  ({ notice, noticeWorkingDays: days, fromOpenFindings: open }) as const;

test("a kind's rule decides what is asked: told, not told, or the planner chooses", () => {
  assert.deepEqual(kindAsks(rule("announced", 5)), { announce: "told", days: 5, rechecks: false });
  assert.deepEqual(kindAsks(rule("unannounced", 0)), {
    announce: "not_told",
    days: 0,
    rechecks: false,
  });
  assert.deepEqual(kindAsks(rule("either", 1)), { announce: "choose", days: 1, rechecks: false });
  assert.equal(kindAsks(rule("announced", 2, true)).rechecks, true);
  assert.equal(kindAsks(rule("announced", null)).days, null);
});

test("the notice is sent only when the planner chose it, and the academy is told by the rule or the choice", () => {
  const told = kindAsks(rule("announced", 5));
  const quiet = kindAsks(rule("unannounced", 0));
  const either = kindAsks(rule("either", 1));
  assert.equal(noticeToSend(told, "unannounced"), undefined);
  assert.equal(noticeToSend(quiet, "announced"), undefined);
  assert.equal(noticeToSend(either, "unannounced"), "unannounced");
  assert.equal(academyIsTold(told, "unannounced"), true);
  assert.equal(academyIsTold(quiet, "announced"), false);
  assert.equal(academyIsTold(either, "announced"), true);
  assert.equal(academyIsTold(either, "unannounced"), false);
});

test("a follow-up with nothing open and a measure visit with no measure get a note, never a refusal", () => {
  const follow = kindAsks(rule("announced", 2, true));
  const measure = kindAsks(rule("either", 1));
  const none = { openFindings: 0, measureInForce: false };
  assert.deepEqual(kindNotes("follow_up", follow, none), ["no_open_findings"]);
  assert.deepEqual(kindNotes("follow_up", follow, { ...none, openFindings: 3 }), []);
  assert.deepEqual(kindNotes("measure_in_force", measure, none), ["no_measure"]);
  assert.deepEqual(kindNotes("measure_in_force", measure, { ...none, measureInForce: true }), []);
  assert.deepEqual(kindNotes("routine", kindAsks(rule("announced", 5)), none), []);
});
