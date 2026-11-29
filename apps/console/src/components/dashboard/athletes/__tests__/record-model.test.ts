import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  athleteBrief,
  athleteRecordActions,
  guardianBrief,
  teamBrief,
  type AthleteBriefFacts,
} from "../record-model";

const athlete = (over: Partial<AthleteBriefFacts> = {}): AthleteBriefFacts => ({
  firstName: "Sara",
  status: "active",
  activeTeams: 1,
  eligibility: "eligible",
  documentsNeedingAttention: 0,
  attendanceRate: 90,
  openTransfers: 0,
  ...over,
});

describe("athlete brief", () => {
  it("says everything is in order when nothing needs attention and nothing is known", () => {
    const b = athleteBrief(athlete({ attendanceRate: null }));
    assert.deepEqual(
      b.lines.map((l) => l.id),
      ["clear"],
    );
  });

  it("never shows more than three lines or three suggestions", () => {
    const b = athleteBrief(
      athlete({
        status: "suspended",
        eligibility: "ineligible",
        documentsNeedingAttention: 2,
        openTransfers: 1,
        attendanceRate: 40,
      }),
    );
    assert.equal(b.lines.length, 3);
    assert.ok(b.suggestions.length <= 3);
    assert.deepEqual(
      b.lines.map((l) => l.id),
      ["status", "eligibility", "documents"],
    );
  });

  it("makes no attendance line when no session was recorded", () => {
    const b = athleteBrief(athlete({ attendanceRate: null, documentsNeedingAttention: 1 }));
    assert.ok(!b.lines.some((l) => l.id === "attendance"));
  });

  it("flags low attendance and offers to look into it", () => {
    const b = athleteBrief(athlete({ attendanceRate: 50 }));
    assert.equal(b.lines.find((l) => l.id === "attendance")?.tone, "warning");
    assert.ok(b.suggestions.some((s) => s.id === "attendance"));
  });

  it("flags an unplaced active athlete", () => {
    const b = athleteBrief(athlete({ activeTeams: 0, attendanceRate: null }));
    assert.equal(b.lines[0]?.id, "unplaced");
  });
});

describe("team brief", () => {
  const team = {
    name: "U10 Blue",
    status: "active" as const,
    athleteCount: 12,
    capacity: 12,
    hasHeadCoach: true,
    hasNextSession: true,
    attendanceRate: 88,
  };

  it("names a full roster and a missing coach first", () => {
    const b = teamBrief({ ...team, hasHeadCoach: false });
    assert.deepEqual(
      b.lines.map((l) => l.id),
      ["coach", "full", "attendance"],
    );
  });

  it("offers no suggestion: the Assistant has no team facts yet", () => {
    assert.deepEqual(teamBrief(team).suggestions, []);
  });

  it("says nothing about coach or places for an archived team", () => {
    const b = teamBrief({ ...team, status: "archived", hasHeadCoach: false, attendanceRate: null });
    assert.deepEqual(
      b.lines.map((l) => l.id),
      ["archived"],
    );
  });
});

describe("guardian brief", () => {
  it("is clear when nothing is open", () => {
    const b = guardianBrief({
      name: "Huda",
      linkStatus: "active",
      consentsNotGiven: 0,
      hasPhone: true,
      isPayer: false,
    });
    assert.equal(b.lines[0]?.id, "clear");
  });
});

describe("athlete record actions", () => {
  const base = {
    can: { edit: true, requestTransfer: true, changeStatus: true },
    activeEnrollments: 1,
    statusActions: [
      { action: "suspend" as const, blockedReason: null },
      { action: "archive" as const, blockedReason: "Open invoices" },
    ],
    hasGuardian: true,
  };

  it("follows the server's permissions and keeps a blocked action with its reason", () => {
    const plan = athleteRecordActions(base);
    assert.deepEqual(
      plan.map((p) => p.id),
      ["edit", "transfer", "message", "suspend", "archive"],
    );
    assert.equal(plan.at(-1)?.blockedReason, "Open invoices");
  });

  it("offers nothing the server did not allow", () => {
    const plan = athleteRecordActions({
      ...base,
      can: { edit: false, requestTransfer: false, changeStatus: false },
      hasGuardian: false,
    });
    assert.deepEqual(plan, []);
  });

  it("offers a transfer only while the athlete has an active enrolment", () => {
    const plan = athleteRecordActions({ ...base, activeEnrollments: 0 });
    assert.ok(!plan.some((p) => p.id === "transfer"));
  });
});
