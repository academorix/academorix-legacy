import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { AdminAthleteDetail, CoachNote, GuardianView } from "@academorix/api";

import {
  activeTeams,
  canSubmit,
  defaultTeamId,
  groupByPeriod,
  guardianNames,
  hasPeriods,
  noteInput,
  shareCopy,
} from "../coach-notes-model";

const enrollment = (teamId: string, endedOn: string | null) =>
  ({
    endedOn,
    seasonName: "2026/27",
    team: { id: teamId, name: `Team ${teamId}`, sportKey: "padel", ageGroup: "U12", level: "a" },
  }) as unknown as AdminAthleteDetail["enrollments"][number];

const note = (id: string, period: string | null) => ({ id, period }) as unknown as CoachNote;

const guardian = (first: string, last: string, linkStatus: string) =>
  ({ user: { firstName: first, lastName: last }, linkStatus }) as unknown as GuardianView;

describe("coach note teams", () => {
  it("lists the teams the athlete is on now, once each", () => {
    const teams = activeTeams([
      enrollment("a", null),
      enrollment("b", "2026-05-01"),
      enrollment("a", null),
      enrollment("c", null),
    ]);
    assert.deepEqual(
      teams.map((t) => t.id),
      ["a", "c"],
    );
    assert.equal(teams[0]!.seasonName, "2026/27");
  });

  it("preselects the only team and leaves several to the coach", () => {
    assert.equal(defaultTeamId(activeTeams([enrollment("a", null)])), "a");
    assert.equal(defaultTeamId(activeTeams([enrollment("a", null), enrollment("c", null)])), null);
    assert.equal(defaultTeamId([]), null);
  });
});

describe("coach note form", () => {
  it("needs words and a team, and sets no length of its own", () => {
    assert.equal(canSubmit({ body: "  ", teamId: "a" }), false);
    assert.equal(canSubmit({ body: "Good first touch", teamId: null }), false);
    assert.equal(canSubmit({ body: "Good first touch", teamId: "a" }), true);
    assert.equal(canSubmit({ body: "x".repeat(5000), teamId: "a" }), true);
  });

  it("trims the text and sends no period rather than an empty one", () => {
    assert.deepEqual(noteInput({ body: "  Calm under pressure \n", period: "  " }), {
      body: "Calm under pressure",
      period: null,
    });
    assert.deepEqual(noteInput({ body: "x", period: " Term 1 " }), { body: "x", period: "Term 1" });
  });
});

describe("share confirmation", () => {
  it("names the guardians who have an account linked", () => {
    assert.deepEqual(
      guardianNames([
        guardian("Mona", "Saleh", "active"),
        guardian("Omar", "Saleh", "pending_claim"),
        guardian("Layla", "", "active"),
      ]),
      ["Mona Saleh", "Layla"],
    );
  });

  it("words sharing with names, sharing without, and taking back", () => {
    assert.equal(
      shareCopy({ toShare: true, guardianNames: ["Mona Saleh"] }).bodyKey,
      "console.coachNotes.confirm.share.bodyNames",
    );
    assert.equal(
      shareCopy({ toShare: true, guardianNames: [] }).bodyKey,
      "console.coachNotes.confirm.share.body",
    );
    const back = shareCopy({ toShare: false, guardianNames: ["Mona Saleh"] });
    assert.equal(back.titleKey, "console.coachNotes.confirm.unshare.title");
    assert.equal(back.confirmKey, "console.coachNotes.unshare");
  });
});

describe("grouping by period", () => {
  it("does not group notes that carry no period", () => {
    assert.equal(hasPeriods([note("1", null), note("2", " ")]), false);
    assert.equal(hasPeriods([note("1", null), note("2", "Term 1")]), true);
  });

  it("keeps the server's order, groups by label and puts the unlabelled last", () => {
    const groups = groupByPeriod([
      note("1", null),
      note("2", "Term 2"),
      note("3", "Term 1"),
      note("4", "Term 2"),
    ]);
    assert.deepEqual(
      groups.map((g) => [g.period, g.notes.map((n) => n.id)]),
      [
        ["Term 2", ["2", "4"]],
        ["Term 1", ["3"]],
        [null, ["1"]],
      ],
    );
  });
});
