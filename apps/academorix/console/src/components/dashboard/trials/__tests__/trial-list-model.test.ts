import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { TrialCandidateView } from "@academorix/api";

import { runnableMoves, trialAccess, trialMoveOptions } from "../trial-list-model";

const base = {
  id: "tcd_1",
  slotId: "tsl_1",
  teamId: "team_1",
  teamName: "U10",
  startsAt: "2026-11-01T10:00:00Z",
  child: { firstName: "A", lastName: "B", dateOfBirth: "2016-01-01", gender: "male", age: 10 },
  guardian: null,
  source: null,
  status: "invited",
  decision: null,
  note: null,
  registrationId: null,
  invitedAt: "2026-10-20T10:00:00Z",
  can: { attend: true, decide: true, convert: false },
} as unknown as TrialCandidateView;

const ctx = { started: true, teamScoped: false };

describe("trialMoveOptions", () => {
  it("an invited trialist can be marked attended; outcomes wait for attendance", () => {
    const run = runnableMoves(base, ctx).map((o) => o.to);
    assert.deepEqual(run, ["attended"]);
    const blocked = trialMoveOptions(base, ctx).filter((o) => o.move.kind === "blocked");
    assert.deepEqual(
      blocked.map((o) => o.to),
      ["offer", "waitlist", "decline"],
    );
  });
  it("an attended trialist can be offered, waitlisted or declined", () => {
    const c = { ...base, status: "attended" } as TrialCandidateView;
    assert.deepEqual(
      runnableMoves(c, ctx).map((o) => o.to),
      ["offer", "waitlist", "decline"],
    );
  });
  it("a role that cannot decide gets no outcome move", () => {
    const c = {
      ...base,
      status: "attended",
      can: { attend: false, decide: false, convert: false },
    } as TrialCandidateView;
    assert.deepEqual(runnableMoves(c, ctx), []);
  });
  it("a converted trialist has nothing to move", () => {
    const c = { ...base, registrationId: "reg_1" } as unknown as TrialCandidateView;
    assert.deepEqual(runnableMoves(c, ctx), []);
  });
});

describe("trialAccess", () => {
  it("follows the server's flags", () => {
    assert.equal(trialAccess({ invite: true, schedule: true }, false), "frontDesk");
    assert.equal(trialAccess({ invite: false, schedule: false }, true), "coach");
    assert.equal(trialAccess({ invite: false, schedule: false }, false), "viewOnly");
  });
});
