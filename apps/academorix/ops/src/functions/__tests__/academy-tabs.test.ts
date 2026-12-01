import assert from "node:assert/strict";
import { test } from "node:test";

import { ACADEMY_TABS, academyTabOf, memberCount, withAcademyTab } from "../academy-tabs.ts";

test("the six drawn tabs, in the board's order", () => {
  assert.deepEqual(
    [...ACADEMY_TABS],
    ["overview", "subscription", "payments", "members", "switches", "activity"],
  );
});

test("the address names the tab; none or an unknown name is Overview", () => {
  assert.equal(academyTabOf("members"), "members");
  assert.equal(academyTabOf("activity"), "activity");
  assert.equal(academyTabOf(null), "overview");
  assert.equal(academyTabOf(""), "overview");
  assert.equal(academyTabOf("billing"), "overview");
});

test("choosing a tab writes ?tab=, Overview drops it, other parameters stay", () => {
  assert.equal(withAcademyTab("", "members"), "?tab=members");
  assert.equal(withAcademyTab("?tab=members", "overview"), "");
  assert.equal(withAcademyTab("?x=1&tab=members", "switches"), "?x=1&tab=switches");
  assert.equal(withAcademyTab("?x=1&tab=members", "overview"), "?x=1");
  assert.equal(withAcademyTab("?x=1", "nonsense"), "?x=1");
});

test("the Members count is each person once across owners and staff", () => {
  assert.equal(memberCount([], []), 0);
  assert.equal(
    memberCount([{ userId: "u1" }, { userId: "u2" }], [{ userId: "u2" }, { userId: "u3" }]),
    3,
  );
});
