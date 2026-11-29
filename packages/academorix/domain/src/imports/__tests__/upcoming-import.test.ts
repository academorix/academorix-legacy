import { describe, expect, it } from "vitest";

import {
  UPCOMING_SESSION_TEMPLATE_CSV,
  validateUpcomingSessionImport,
  type UpcomingClashFinder,
  type UpcomingSessionContext,
} from "../upcoming-import";

// 2026-11-10 16:00 in Dubai.
const NOW = "2026-11-10T12:00:00Z";
const ctx: UpcomingSessionContext = {
  teams: [
    { id: "tea_a", name: "U10 Blue" },
    { id: "tea_b", name: "U12 Red" },
    { id: "tea_c", name: "U12 red" },
  ],
  resources: [
    { id: "res_1", name: "Pitch 1" },
    { id: "res_2", name: "Hall" },
    { id: "res_3", name: "Hall" },
  ],
  timeZone: "Asia/Dubai",
  now: NOW,
  horizonEnd: "2027-05-10T12:00:00Z",
  existing: new Set(["new-2"]),
};
const HEAD = "external_id,team,kind,title,start,duration_minutes,location,status";

describe("validateUpcomingSessionImport", () => {
  it("creates typed rows from CSV with defaults, and a space named by its name or id", () => {
    const r = validateUpcomingSessionImport(
      {
        csv: [
          HEAD,
          "new-1,u10 blue,,Training,2026-11-12 17:00,,pitch 1,",
          "new-3,U10 Blue,match,Cup,2026-11-13 17:00,90,res_2,scheduled",
          "new-4,U10 Blue,training,T,2026-11-14 17:00,60,Away ground,",
        ].join("\n"),
      },
      ctx,
    );
    expect([r.valid, r.invalid, r.existing, r.clashes]).toEqual([3, 0, 0, 0]);
    expect(r.rows[0]!.row).toMatchObject({
      externalId: "new-1",
      teamId: "tea_a",
      kind: "training",
      durationMinutes: 60,
      venue: "pitch 1",
      resourceIds: ["res_1"],
      status: "scheduled",
      startsAt: "2026-11-12T13:00:00.000Z",
      endsAt: "2026-11-12T14:00:00.000Z",
    });
    expect(r.rows[1]!.row!.resourceIds).toEqual(["res_2"]);
    // Free text that names no space is just the venue label.
    expect(r.rows[2]!.row).toMatchObject({ venue: "Away ground", resourceIds: [] });
  });

  it("takes JSON rows with the same keys", () => {
    const r = validateUpcomingSessionImport(
      {
        rows: [
          {
            external_id: "j1",
            team: "tea_b",
            title: "T",
            start: "2026-11-12 17:00",
            duration_minutes: 90,
          },
        ],
      },
      ctx,
    );
    expect(r.valid).toBe(1);
    expect(r.rows[0]!.row!.durationMinutes).toBe(90);
  });

  it("refuses the past, less than five minutes ahead, and beyond the horizon", () => {
    const r = validateUpcomingSessionImport(
      {
        csv: [
          HEAD,
          "p1,U10 Blue,training,T,2026-11-09 15:00,60,,",
          "p2,U10 Blue,training,T,2026-11-10 16:03,60,,",
          "p3,U10 Blue,training,T,2026-11-10 16:06,60,,",
          "p4,U10 Blue,training,T,2027-05-12 15:00,60,,",
          "p5,U10 Blue,training,T,2027-05-10 15:00,60,,",
        ].join("\n"),
      },
      ctx,
    );
    expect(r.rows.map((x) => x.errors[0]?.field ?? null)).toEqual([
      "start",
      "start",
      null,
      "start",
      null,
    ]);
    expect(r.rows[3]!.errors[0]!.message).toContain("2027-05-10");
    expect(r.valid).toBe(2);
  });

  it("allows only scheduled (or empty) status", () => {
    const r = validateUpcomingSessionImport(
      {
        csv: [
          HEAD,
          "s1,U10 Blue,training,T,2026-11-12 17:00,60,,cancelled",
          "s2,U10 Blue,training,T,2026-11-13 17:00,60,,postponed",
          "s3,U10 Blue,training,T,2026-11-14 17:00,60,,Scheduled",
        ].join("\n"),
      },
      ctx,
    );
    expect(r.rows.map((x) => x.errors[0]?.field ?? null)).toEqual(["status", "status", null]);
  });

  it("reports a loaded external id as exists, even once its start has passed", () => {
    const r = validateUpcomingSessionImport(
      {
        csv: [
          HEAD,
          "new-2,U10 Blue,training,T,2026-11-12 17:00,60,,",
          "new-2b,U10 Blue,training,T,2026-11-13 17:00,60,,",
        ].join("\n"),
      },
      { ...ctx, existing: new Set(["new-2", "new-2b"]), now: "2026-11-20T12:00:00Z" },
    );
    expect([r.existing, r.valid, r.invalid]).toEqual([2, 0, 0]);
  });

  it("finds file errors, bad cells, duplicates, unknown and ambiguous teams and spaces", () => {
    expect(validateUpcomingSessionImport({ csv: "team,title\nx,y" }, ctx).fileErrors[0]).toMatch(
      /Missing columns: external_id, start/,
    );
    expect(validateUpcomingSessionImport({}, ctx).fileErrors).toEqual(["The file is empty"]);
    const r = validateUpcomingSessionImport(
      {
        csv: [
          HEAD,
          "d1,U10 Blue,training,T,2026-11-12 17:00,60,,",
          "d1,U10 Blue,training,T,2026-11-12 19:00,60,,",
          "d2,Nobody,training,T,2026-11-12 17:00,60,,",
          "d3,U12 Red,training,T,2026-11-12 17:00,60,,",
          "d4,U10 Blue,friendly,,2026-11-12 17:00,2,,",
          "d5,U10 Blue,training,T,2026-11-12 17:00,60,Hall,",
          "d6,U10 Blue,training,T,soon,60,,",
        ].join("\n"),
      },
      ctx,
    );
    expect(r.rows.map((x) => x.errors.map((e) => e.field))).toEqual([
      [],
      ["external_id"],
      ["team"],
      ["team"],
      ["kind", "title", "duration_minutes"],
      ["location"],
      ["start"],
    ]);
    expect(r.rows[3]!.errors[0]!.message).toContain("use the team's id");
  });

  it("marks a clash invalid on start, names its kind and checks against earlier rows", () => {
    const seen: string[] = [];
    // A finder in the service's shape: the venue is taken by "ext-booked", and two rows of
    // one team can't overlap.
    const findClashes: UpcomingClashFinder = (slot, earlier) => {
      seen.push(`${slot.id}:${earlier.length}`);
      if (slot.resourceIds.includes("res_1") && slot.start === "2026-11-12T13:00:00.000Z")
        return [{ kind: "resource", message: "Pitch 1 is booked by Booked" }];
      if (earlier.some((o) => o.teamId === slot.teamId && o.start < slot.end && slot.start < o.end))
        return [{ kind: "team", message: "U10 Blue already has a session then" }];
      return [];
    };
    const r = validateUpcomingSessionImport(
      {
        csv: [
          HEAD,
          "c1,U10 Blue,training,T,2026-11-12 17:00,60,Pitch 1,",
          "c2,U10 Blue,training,T,2026-11-13 17:00,60,Pitch 1,",
          "c3,U10 Blue,training,T,2026-11-13 17:30,60,,",
          "new-2,U10 Blue,training,T,2026-11-12 17:00,60,Pitch 1,",
        ].join("\n"),
      },
      { ...ctx, findClashes },
    );
    expect(r.rows.map((x) => x.clash)).toEqual(["resource", null, "team", null]);
    expect(r.rows[0]).toMatchObject({
      row: null,
      errors: [{ field: "start", message: "Pitch 1 is booked by Booked" }],
    });
    expect(r.rows[3]!.exists).toBe(true);
    expect([r.valid, r.invalid, r.existing, r.clashes]).toEqual([1, 2, 1, 2]);
    // A rejected row is never offered to the next rows as an occupied slot; an existing one is
    // not asked at all.
    expect(seen).toEqual(["upcoming:c1:0", "upcoming:c2:0", "upcoming:c3:1"]);
  });

  it("ships a template that validates", () => {
    const r = validateUpcomingSessionImport(
      { csv: UPCOMING_SESSION_TEMPLATE_CSV },
      { ...ctx, now: "2026-11-20T12:00:00Z" },
    );
    expect(r.fileErrors).toEqual([]);
    expect(r.total).toBe(2);
  });
});
