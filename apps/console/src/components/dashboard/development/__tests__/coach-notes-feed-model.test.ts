import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { CoachNote } from "@academorix/api";

import { ALL_TEAMS, flattenNotes, groupByDay, teamIdOf } from "../coach-notes-feed-model";

const note = (id: string, createdAt: string) => ({ id, createdAt }) as unknown as CoachNote;

describe("coach notes feed", () => {
  it("sends no team for all my teams and the team's id otherwise", () => {
    assert.equal(teamIdOf(ALL_TEAMS), null);
    assert.equal(teamIdOf("team_1"), "team_1");
  });

  it("joins the pages in order and lists a repeated note once", () => {
    const pages = [
      { items: [note("1", "2026-11-03T08:00:00Z"), note("2", "2026-11-02T08:00:00Z")] },
      { items: [note("2", "2026-11-02T08:00:00Z"), note("3", "2026-11-01T08:00:00Z")] },
    ];
    assert.deepEqual(
      flattenNotes(pages).map((n) => n.id),
      ["1", "2", "3"],
    );
    assert.deepEqual(flattenNotes([]), []);
  });

  it("groups neighbouring notes written on the same day", () => {
    const day = (iso: string) => iso.slice(0, 10);
    const groups = groupByDay(
      [
        note("1", "2026-11-03T18:00:00Z"),
        note("2", "2026-11-03T08:00:00Z"),
        note("3", "2026-11-02T08:00:00Z"),
      ],
      day,
    );
    assert.deepEqual(
      groups.map((g) => [g.day, g.notes.map((n) => n.id)]),
      [
        ["2026-11-03", ["1", "2"]],
        ["2026-11-02", ["3"]],
      ],
    );
  });
});
