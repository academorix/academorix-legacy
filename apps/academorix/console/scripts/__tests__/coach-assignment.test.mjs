#!/usr/bin/env node
/* S.6 / S.7: team writes keep the other coaches; a new head coach demotes the old one. */
import assert from "node:assert/strict";
import { test } from "node:test";

import {
  coachesOf,
  teamDraft,
  withCoach,
} from "../../src/components/dashboard/bulk/coach-assignment.ts";

const staff = [
  { staff: { id: "stf_a" }, teams: [{ id: "tea_1", role: "head_coach" }] },
  {
    staff: { id: "stf_b" },
    teams: [
      { id: "tea_1", role: "assistant" },
      { id: "tea_2", role: "head_coach" },
    ],
  },
  { staff: { id: "stf_c" }, teams: [] },
];

test("coachesOf reads a team's coaches from the staff directory", () => {
  assert.deepEqual(coachesOf("tea_1", staff), [
    { staffId: "stf_a", role: "head_coach" },
    { staffId: "stf_b", role: "assistant" },
  ]);
  assert.deepEqual(coachesOf("tea_9", staff), []);
});

test("withCoach adds an assistant without touching the head coach", () => {
  assert.deepEqual(withCoach(coachesOf("tea_1", staff), "stf_c", "assistant"), [
    { staffId: "stf_a", role: "head_coach" },
    { staffId: "stf_b", role: "assistant" },
    { staffId: "stf_c", role: "assistant" },
  ]);
});

test("a new head coach moves the previous head to assistant; re-assigning changes the role", () => {
  const next = withCoach(coachesOf("tea_1", staff), "stf_b", "head_coach");
  assert.deepEqual(next, [
    { staffId: "stf_a", role: "assistant" },
    { staffId: "stf_b", role: "head_coach" },
  ]);
  assert.equal(next.filter((c) => c.role === "head_coach").length, 1);
});

test("teamDraft keeps the team and applies the patch", () => {
  const row = {
    team: {
      id: "tea_1",
      branchScopeId: "scp_1",
      seasonId: "",
      name: "U10",
      sportKey: "football",
      ageGroup: "U10",
      level: "development",
      capacity: 18,
      status: "active",
    },
  };
  const d = teamDraft(row, [], { status: "archived" });
  assert.equal(d.teamId, "tea_1");
  assert.equal(d.seasonId, null);
  assert.equal(d.status, "archived");
  assert.deepEqual(d.coaches, []);
});
