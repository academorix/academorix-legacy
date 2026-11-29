import { withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { competition } from "~encore/clients";

import { authAs, grant, idem } from "../../../../../../lib/testing";
import { FixtureRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import { past, world, type World } from "../../../__tests__/test-world";

/*
 * Oryx import, row MS-1d: the import of past match results (past-matches-import.ts). A match loads
 * once per team, opponent and kick-off; a dry run writes nothing; the fixture is completed with a
 * score only and lives in an "Imported matches" competition (never a live table); only managers
 * may load; the future and set- or time-scored sports are refused.
 */

let w: World;
const HEAD =
  "external_id,team,opponent,start,home_away,our_score,their_score,venue,competition,duration_minutes";
const day = (n: number) => past(n).slice(0, 10);
const csv = (...rows: string[]) => [HEAD, ...rows].join("\n");
const row = (id: string, days: number, opp = "Falcons FC", ha = "home", us = 3, them = 1) =>
  `${id},${w.u10.id},${opp},${day(days)} 10:00,${ha},${us},${them},Main pitch,,`;

const run = (c: string, dryRun: boolean, key = idem(), authData = w.owner) =>
  competition.importPastMatches({ idempotencyKey: key, csv: c, dryRun }, { authData });

const loaded = async () =>
  withTenant(await getOrm(), { tenantID: w.tenantId }, (em) =>
    em.find(FixtureRow, { status: "completed" }, { filters: { scope: false } }),
  );

beforeAll(async () => {
  w = await world("pastm");
});

describe("importPastMatches", () => {
  it("dry run reports every row and writes nothing", async () => {
    const before = (await loaded()).length;
    const r = await run(
      csv(row("d-1", 30), row("d-2", -3), `d-3,Nobody,X,${day(5)} 10:00,,1,1,,,`),
      true,
    );
    expect([r.valid, r.invalid, r.existing, r.created.length]).toEqual([1, 2, 0, 0]);
    expect(r.rows[1]!.errors[0]!.field).toBe("start");
    expect(r.rows[2]!.errors[0]!.field).toBe("team");
    expect((await loaded()).length).toBe(before);
  });

  it("commits completed score fixtures once; a retry and a new key skip what is loaded", async () => {
    const key = idem();
    const file = csv(row("c-1", 40), row("c-2", 33, "Rovers", "away", 0, 2));
    const first = await run(file, false, key);
    expect(first.created).toHaveLength(2);
    expect(await run(file, false, key)).toEqual(first);
    const again = await run(file, false);
    expect([again.valid, again.existing, again.created.length]).toEqual([0, 2, 0]);
    const fixtures = (await loaded()).filter((f) => first.created.includes(f.id as string));
    expect(fixtures).toHaveLength(2);
    for (const f of fixtures) {
      expect(f.status).toBe("completed");
      expect(f.result).toMatchObject({ kind: "score" });
      expect(f.eventId).toBeNull();
    }
    // An away match is stored as the opponent's home score first: we lost 0-2 away.
    const away = fixtures.find((f) => (f.result as { home: number }).home === 2);
    expect(away?.result).toMatchObject({ kind: "score", home: 2, away: 0 });
  });

  it("writes one fixture for the same match twice in a file, spacing and case aside", async () => {
    const r = await run(
      csv(row("dup-1", 45, "Harbour  Juniors"), row("dup-2", 45, "harbour juniors")),
      false,
    );
    expect(r.created).toHaveLength(1);
    expect(r.existing).toBe(1);
  });

  it("files the matches in an Imported matches competition, not a live table", async () => {
    await run(csv(row("k-1", 25)), false);
    const { competitions } = await competition.competitions({}, { authData: w.owner });
    const imported = competitions.filter((c) => c.name === "Imported matches");
    expect(imported.length).toBeGreaterThan(0);
    expect(imported.every((c) => c.status === "completed")).toBe(true);
  });

  it("keeps one import competition per team, so another team's results are never listed with it", async () => {
    const r = await run(
      csv(row("t-1", 20), `t-2,${w.u12.id},Hawks,${day(21)} 10:00,,1,0,Main pitch,,`),
      false,
    );
    expect(r.created).toHaveLength(2);
    const made = (await loaded()).filter((f) => r.created.includes(f.id as string));
    expect(new Set(made.map((f) => f.competitionId)).size).toBe(2);
  });

  it("refuses a file with errors on commit, a set or time scored team, and anyone who isn't a manager", async () => {
    await expect(run(csv(row("bad-1", -2)), false)).rejects.toMatchObject({
      code: "failed_precondition",
    });
    const swim = await run(csv(`s-1,${w.swim.id},Dolphins,${day(9)} 10:00,,1,1,,,`), true);
    expect(swim.rows[0]!.errors[0]!.field).toBe("team");
    for (const who of [w.coach, w.guardian])
      await expect(run(csv(row("no-1", 7)), true, idem(), who)).rejects.toMatchObject({
        code: "permission_denied",
      });
  });

  it("a manager on one team's scope loads that team only, never another team's results", async () => {
    // The role is held on U10's scope only: U12 (same branch) is outside the grant.
    const u10Manager = authAs({
      tenantID: w.tenantId,
      grants: [grant("branch_manager", w.u10.path)],
    });
    const mine = await run(csv(row("s-u10", 18)), true, idem(), u10Manager);
    expect([mine.valid, mine.invalid]).toEqual([1, 0]);
    const other = await run(
      csv(`s-u12,${w.u12.id},Hawks,${day(19)} 10:00,,1,0,Main pitch,,`),
      true,
      idem(),
      u10Manager,
    );
    expect([other.valid, other.invalid]).toEqual([0, 1]);
    expect(other.rows[0]!.errors[0]!.field).toBe("team");
  });

  it("takes JSON rows too", async () => {
    const r = await competition.importPastMatches(
      {
        idempotencyKey: idem(),
        dryRun: false,
        rows: [
          {
            external_id: "json-1",
            team: w.u10.id,
            opponent: "Eagles",
            start: `${day(14)} 11:00`,
            our_score: 2,
            their_score: 2,
          },
        ],
      },
      { authData: w.owner },
    );
    expect(r.created).toHaveLength(1);
  });
});
