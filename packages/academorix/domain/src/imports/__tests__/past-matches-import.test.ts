import { describe, expect, it } from "vitest";

import {
  IMPORTED_MATCHES_COMPETITION,
  PAST_MATCH_TEMPLATE_CSV,
  validatePastMatchesImport,
  type PastMatchContext,
} from "../past-matches-import";

const ctx: PastMatchContext = {
  teams: [
    { id: "tea_a", name: "U10 Blue", scoring: "score" },
    { id: "tea_b", name: "U12 Red", scoring: "score" },
    { id: "tea_c", name: "U12 red", scoring: "score" },
    { id: "tea_t", name: "Tennis Squad", scoring: "sets" },
  ],
  timeZone: "Asia/Dubai",
  now: "2026-11-10T12:00:00Z",
  existing: new Set(["old-2"]),
};
const HEAD =
  "external_id,team,opponent,start,home_away,our_score,their_score,venue,competition,duration_minutes";

describe("validatePastMatchesImport", () => {
  it("creates typed rows from CSV with defaults (home, 90 minutes, the imports competition)", () => {
    const r = validatePastMatchesImport(
      { csv: `${HEAD}\nold-1,u10 blue,Falcons FC,2026-03-07 10:00,,3,1,Main pitch,,` },
      ctx,
    );
    expect(r.fileErrors).toEqual([]);
    expect(r.valid).toBe(1);
    expect(r.rows[0]?.row).toMatchObject({
      externalId: "old-1",
      teamId: "tea_a",
      opponent: "Falcons FC",
      startsAt: "2026-03-07T06:00:00.000Z",
      endsAt: "2026-03-07T07:30:00.000Z",
      homeAway: "home",
      ourScore: 3,
      theirScore: 1,
      venue: "Main pitch",
      competition: IMPORTED_MATCHES_COMPETITION,
    });
  });

  it("refuses a match that is not over yet and one older than ten years", () => {
    const r = validatePastMatchesImport(
      {
        csv: [
          HEAD,
          "f,U10 Blue,Rovers,2026-11-10 17:00,,1,0,,,",
          "o,U10 Blue,Rovers,2012-01-01 10:00,,1,0,,,",
        ].join("\n"),
      },
      ctx,
    );
    expect(r.rows[0]?.errors[0]?.message).toMatch(/over already/);
    expect(r.rows[1]?.errors[0]?.message).toMatch(/at most 10 years/);
    expect(r.invalid).toBe(2);
  });

  it("checks scores, home or away, team and the sport's scoring", () => {
    const r = validatePastMatchesImport(
      {
        csv: [
          HEAD,
          "a,U10 Blue,X,2026-03-07 10:00,,x,1,,,",
          "b,U10 Blue,X,2026-03-07 10:00,,1,100,,,",
          "c,U10 Blue,X,2026-03-07 10:00,neutral,1,1,,,",
          "d,U99,X,2026-03-07 10:00,,1,1,,,",
          "e,u12 red,X,2026-03-07 10:00,,1,1,,,",
          "g,Tennis Squad,X,2026-03-07 10:00,,6,4,,,",
          "h,U10 Blue,,2026-03-07 10:00,,1,1,,,",
        ].join("\n"),
      },
      ctx,
    );
    const f = r.rows.map((x) => x.errors.map((e) => e.field));
    expect(f).toEqual([
      ["our_score"],
      ["their_score"],
      ["home_away"],
      ["team"],
      ["team"],
      ["team"],
      ["opponent"],
    ]);
  });

  it("is safe to run twice and flags a repeated external id", () => {
    const r = validatePastMatchesImport(
      {
        csv: [
          HEAD,
          "old-2,U10 Blue,X,2026-03-07 10:00,,1,1,,,",
          "n,U10 Blue,X,2026-03-08 10:00,,1,1,,,",
          "n,U10 Blue,Y,2026-03-09 10:00,,1,1,,,",
        ].join("\n"),
      },
      ctx,
    );
    expect(r.rows[0]?.exists).toBe(true);
    expect(r.existing).toBe(1);
    expect(r.rows[2]?.errors[0]?.field).toBe("external_id");
    expect(r.valid).toBe(1);
  });

  it("reports file errors and ships a working template", () => {
    expect(validatePastMatchesImport({ csv: "title\nx" }, ctx).fileErrors[0]).toMatch(
      /Missing columns/,
    );
    const t = validatePastMatchesImport({ csv: PAST_MATCH_TEMPLATE_CSV }, ctx);
    expect(t.invalid).toBe(0);
    expect(t.valid).toBe(2);
  });
});
