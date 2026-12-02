import { withTenant } from "@academorix/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { competition, config } from "~encore/clients";

import type { AuthData } from "../../../../../../platform/service-kit/auth-data";
import { authAs, idem } from "../../../../../../platform/service-kit/testing";
import { FixtureRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import { code, draftFor, world, type World } from "../../../__tests__/test-world";

/*
 * L-C1 (ACA-1452): the two internal reads. The season reel's: one child's completed matches with
 * their own goals and the score from our side. The reception screen's: today's matches with team
 * names and counts only, no person, and no count where the website's rule hides scores (under 9,
 * an unreadable age group not shown by hand, the hide-scores switch). Another academy reads nothing.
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

/** The team's website switches, saved by the owner (a stored row: a choice made by hand). */
const siteSwitches = (hideScores: boolean) =>
  competition.saveTeamSite(
    { idempotencyKey: idem(), teamId: w.u10.id, showResults: true, hideScores },
    { authData: w.owner },
  );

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

  it("an unreadable age group shows no count unless the academy showed scores by hand", async () => {
    const row = async () =>
      (await competition.receptionScores({ tenantId: w.tenantId, ...todayWindow() })).scores.find(
        (s) => s.fixtureId === today,
      );
    try {
      for (const g of ["2019", "Squad B"]) {
        await competition.syncTeam({ tenantId: w.tenantId, team: u10Team(g) });
        expect({ g, r: await row() }).toMatchObject({
          g,
          r: { ours: null, theirs: null, scoresHidden: true },
        });
      }
      await siteSwitches(false);
      expect(await row()).toMatchObject({ ours: 1, theirs: 0, scoresHidden: false });
    } finally {
      await competition.syncTeam({ tenantId: w.tenantId, team: u10Team("U12") });
    }
  });

  it("the academy's hide-scores switch hides the count for any age group", async () => {
    await siteSwitches(true);
    try {
      const r = await competition.receptionScores({ tenantId: w.tenantId, ...todayWindow() });
      expect(r.scores.find((s) => s.fixtureId === today)).toMatchObject({
        ours: null,
        theirs: null,
        scoresHidden: true,
      });
    } finally {
      await siteSwitches(false);
    }
  });

  it("another academy's day holds none of these matches", async () => {
    const r = await competition.receptionScores({ tenantId: B.tenantId, ...todayWindow() });
    expect(r.scores.map((s) => s.fixtureId)).not.toContain(today);
  });
});
