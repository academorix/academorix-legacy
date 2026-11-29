import { withTenant } from "@academorix/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { competition, config } from "~encore/clients";

import type { AuthData } from "../../lib/auth-data";
import { authAs, idem } from "../../lib/testing";
import { FixtureRow } from "./entities";
import { getOrm } from "./orm";
import { code, draftFor, world, type World } from "./test-world";

/*
 * L-C1 (ACA-1452): the two internal reads. The season reel's: one child's completed matches with
 * their own goals and the score from our side. The reception screen's: today's matches with team
 * names and counts only, no person, and no count for a team under 9. Another academy reads nothing.
 */

const DAY = 86_400_000;
let w: World;
let B: World;
let child = "";
let played: string[] = [];
let today = "";

const operator: AuthData = {
  ...authAs({ tenantID: null, name: "Platform Operator", operator: true }),
  secondFactor: "totp",
};
const flag = (key: string, value: boolean | null) =>
  config.setFlagOverride(
    { idempotencyKey: idem(), layer: "tenant", tenantId: w.tenantId, key, value, reason: "test" },
    { authData: operator },
  );

const u10Team = (ageGroup: string) => ({
  id: w.u10.id,
  scopePath: w.u10.path,
  name: "U10 Boys",
  sportKey: "football",
  ageGroup,
  level: "development",
  status: "active",
  seasonId: "sea_x",
});

beforeAll(async () => {
  w = await world("seasonreads");
  B = await world("seasonreadsb");
  child = w.u10.athletes[0] ?? "";
  const d = await competition.createCompetition(draftFor(w, { name: "Season League" }), {
    authData: w.owner,
  });
  const ours = d.rounds.flatMap((r) => r.fixtures).filter((x) => x.team);
  const past = ours.filter((x) => new Date(x.endsAt).getTime() < Date.now() - DAY);
  played = past.slice(0, 2).map((x) => x.id);
  const homeOf = new Map(past.map((x) => [x.id, x.ourSide === "home"]));
  today = ours.find((x) => !played.includes(x.id))?.id ?? "";
  // Two results as the result entry leaves them: a 4-2 win with the child's hat-trick, a 1-2 loss.
  await withTenant(await getOrm(), { tenantID: w.tenantId }, async (em) => {
    const [a, b] = await Promise.all(played.map((id) => em.findOneOrFail(FixtureRow, { id })));
    if (!a || !b) throw new Error("two played fixtures expected");
    const home = (f: typeof a) => homeOf.get(String(f.id)) === true;
    a.status = "completed";
    a.result = { kind: "score", home: home(a) ? 4 : 2, away: home(a) ? 2 : 4, decider: null };
    a.scorers = [{ athleteId: child, count: 3 }];
    b.status = "completed";
    b.result = { kind: "score", home: home(b) ? 1 : 2, away: home(b) ? 2 : 1, decider: null };
    b.scorers = [];
    const t = await em.findOneOrFail(FixtureRow, { id: today });
    t.startsAt = new Date(Date.now() - 30 * 60_000);
    t.endsAt = new Date(Date.now() + 60 * 60_000);
    await em.flush();
  });
});

afterAll(async () => {
  for (const k of ["match.eventLog", "match.live"]) await flag(k, null);
});

describe("athleteSeasonMatches", () => {
  const window = () => ({
    from: new Date(Date.now() - 60 * DAY).toISOString(),
    to: new Date().toISOString(),
  });

  it("the child's completed matches: their own goals and the score from our side", async () => {
    const r = await competition.athleteSeasonMatches({
      tenantId: w.tenantId,
      athleteId: child,
      ...window(),
    });
    expect(r.matches.map((m) => [m.fixtureId, m.goals]).sort()).toEqual(
      [
        [played[0], 3],
        [played[1], 0],
      ].sort(),
    );
    for (const m of r.matches) {
      expect(m.ours + m.theirs).toBeGreaterThan(0);
      expect(typeof m.opponent).toBe("string");
    }
  });

  it("another child's goals never count; another academy reads nothing", async () => {
    const r = await competition.athleteSeasonMatches({
      tenantId: w.tenantId,
      athleteId: w.u10.athletes[1] ?? "",
      ...window(),
    });
    expect(r.matches.every((m) => m.goals === 0)).toBe(true);
    expect(
      await competition.athleteSeasonMatches({
        tenantId: B.tenantId,
        athleteId: child,
        ...window(),
      }),
    ).toEqual({ matches: [] });
  });

  it("refuses a bad window", async () => {
    const now = new Date().toISOString();
    expect(
      await code(
        competition.athleteSeasonMatches({
          tenantId: w.tenantId,
          athleteId: child,
          from: now,
          to: now,
        }),
      ),
    ).toBe("invalid_argument");
  });
});

describe("receptionScores", () => {
  const todayWindow = () => ({
    from: new Date(Date.now() - 12 * 3_600_000).toISOString(),
    to: new Date(Date.now() + 12 * 3_600_000).toISOString(),
  });

  it("today's match: team names and the live count from the log, no person", async () => {
    await flag("match.eventLog", true);
    await flag("match.live", true);
    const [a] = w.u10.athletes;
    await competition.syncMatchEvents(
      {
        idempotencyKey: idem(),
        fixtureId: today,
        events: [
          { clientEventId: "rs-1", kind: "kickoff", minute: 0, period: 1, onPitch: [a ?? ""] },
          { clientEventId: "rs-2", kind: "goal", minute: 9, period: 1, side: "ours", athleteId: a },
          { clientEventId: "rs-3", kind: "note", minute: 10, period: 1, noteText: "P0 limping" },
        ],
      },
      { authData: w.coach },
    );
    const r = await competition.receptionScores({ tenantId: w.tenantId, ...todayWindow() });
    const row = r.scores.find((s) => s.fixtureId === today);
    expect(row).toMatchObject({ teamName: "U10 Boys", ours: 1, theirs: 0, status: "live" });
    expect(JSON.stringify(r)).not.toMatch(/ath_|P0|limping|usr_/);
  });

  it("a team under 9 never shows a count", async () => {
    await competition.syncTeam({ tenantId: w.tenantId, team: u10Team("U8") });
    try {
      const r = await competition.receptionScores({ tenantId: w.tenantId, ...todayWindow() });
      expect(r.scores.find((s) => s.fixtureId === today)).toMatchObject({
        ours: null,
        theirs: null,
        scoresHidden: true,
      });
    } finally {
      await competition.syncTeam({ tenantId: w.tenantId, team: u10Team("U12") });
    }
  });

  it("another academy's day holds none of these matches", async () => {
    const r = await competition.receptionScores({ tenantId: B.tenantId, ...todayWindow() });
    expect(r.scores.map((s) => s.fixtureId)).not.toContain(today);
  });
});
