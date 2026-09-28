import type { Id } from "@academorix/domain";
import { describe, expect, it } from "vitest";

import { isApiError } from "../errors";
import { createFixtureClient } from "./client";

const NOW = new Date("2026-09-23T13:00:00");
const key = () => Math.random().toString(36).slice(2);
const code = async (p: Promise<unknown>) =>
  p.then(
    () => "ok",
    (e: unknown) => (isApiError(e) ? e.code : "unknown"),
  );
const signedIn = async (email: string) => {
  const c = createFixtureClient({ latencyMs: 0, now: NOW });
  await c.signIn({ email });
  return c;
};

describe("competitions — seed and visibility", () => {
  it("seeds a league, a cup and a gala; families see only their teams' competitions", async () => {
    const reem = await signedIn("reem@elite.academy");
    const all = await reem.competitions();
    expect(all.map((c) => c.format).sort()).toEqual(["cup", "gala", "league"]);
    const sara = await signedIn("sara@elite.academy"); // Adam (U10) + Layla (swim)
    expect((await sara.competitions()).map((c) => c.format).sort()).toEqual(["gala", "league"]);
    const cup = all.find((c) => c.format === "cup")!;
    expect(await code(sara.competition(cup.id))).toBe("not_found");
  });

  it("mirrors our league fixtures into the schedule as match events", async () => {
    const reem = await signedIn("reem@elite.academy");
    const league = (await reem.competitions()).find((c) => c.format === "league")!;
    const d = await reem.competition(league.id);
    expect(d.rounds.length).toBe(10);
    expect(d.entries.length).toBe(6);
    const ours = d.rounds.flatMap((r) => r.fixtures).filter((f) => f.ourSide);
    expect(ours.length).toBe(10);
    for (const f of ours) {
      expect(f.eventId).not.toBeNull();
      const ev = reem.world.events.find((e) => e.id === f.eventId)!;
      expect(ev.kind).toBe("match");
      expect(ev.teamId).toBe("tea_u10");
      const opponent = f.ourSide === "home" ? f.away!.name : f.home.name;
      expect(ev.opponent).toBe(opponent);
      if (f.status === "completed") expect(ev.result?.outcome).toBe(f.outcome);
    }
    // Standings with football's 3-1-0: points = 3W + D for every row.
    for (const r of d.standings!) expect(r.points).toBe(3 * r.won + r.drawn);
    expect(d.rules.points).toBe("Win 3 · Draw 1 · Loss 0");
  });

  it("drew the cup's semi-finals from the quarter-final winners", async () => {
    const reem = await signedIn("reem@elite.academy");
    const cup = (await reem.competitions()).find((c) => c.format === "cup")!;
    const d = await reem.competition(cup.id);
    expect(d.rounds.map((r) => r.label)).toEqual(["Quarter-finals", "Semi-finals"]);
    expect(d.standings).toBeNull();
    const semi = d.rounds[1]!.fixtures.find((f) => f.ourSide)!;
    expect(semi.status).toBe("scheduled");
    expect(semi.eventId).not.toBeNull();
  });
});

describe("results entry", () => {
  it("lets the team's coach enter a score + scorers; updates the event and table", async () => {
    const reem = await signedIn("reem@elite.academy");
    const league = (await reem.competitions()).find((c) => c.format === "league")!;
    const c = reem;
    await c.signIn({ email: "omar@elite.academy" });
    const open = (await c.fixtures({ competitionId: league.id, when: "upcoming" })).find(
      (f) => f.ourSide && Date.parse(f.startsAt) < NOW.getTime(),
    );
    // Seed leaves no started-but-unscored fixture; enter the next one after moving it earlier.
    let target = open;
    if (!target) {
      await c.signIn({ email: "reem@elite.academy" });
      const next = (await c.fixtures({ competitionId: league.id, when: "upcoming" })).find(
        (f) => f.ourSide,
      )!;
      await c.rescheduleFixture({
        idempotencyKey: key(),
        fixtureId: next.id,
        startsAt: new Date(NOW.getTime() - 3 * 3600_000).toISOString(),
      });
      await c.signIn({ email: "omar@elite.academy" });
      target = (await c.fixtures({ competitionId: league.id })).find((f) => f.id === next.id)!;
    }
    const detail = await c.fixture(target.id);
    const side = detail.ourSide === "home" ? "home" : "away";
    const result = {
      kind: "score" as const,
      home: side === "home" ? 3 : 1,
      away: side === "home" ? 1 : 3,
      decider: null,
    };
    const scorer = detail.roster[0]!.athleteId;
    const out = await c.enterFixtureResult({
      idempotencyKey: key(),
      fixtureId: target.id,
      version: detail.version,
      result,
      scorers: [{ athleteId: scorer, count: 2 }],
    });
    expect(out.fixture.status).toBe("completed");
    expect(out.fixture.outcome).toBe("win");
    expect(out.fixture.scorers[0]!.count).toBe(2);
    const ev = c.world.events.find((e) => e.id === out.fixture.eventId)!;
    expect(ev.result).toEqual({ ours: 3, theirs: 1, outcome: "win" });
    expect(ev.status).toBe("completed");
    // Stale version → aborted.
    expect(
      await code(
        c.enterFixtureResult({
          idempotencyKey: key(),
          fixtureId: target.id,
          version: detail.version,
          result,
        }),
      ),
    ).toBe("aborted");
    // More scorer goals than the team scored → invalid.
    expect(
      await code(
        c.enterFixtureResult({
          idempotencyKey: key(),
          fixtureId: target.id,
          version: out.fixture.version,
          result,
          scorers: [{ athleteId: scorer, count: 4 }],
        }),
      ),
    ).toBe("invalid_argument");
  });

  it("refuses results from other coaches, families, and before kick-off", async () => {
    const reem = await signedIn("reem@elite.academy");
    const league = (await reem.competitions()).find((c) => c.format === "league")!;
    const future = (await reem.fixtures({ competitionId: league.id, when: "upcoming" })).find(
      (f) => f.ourSide,
    )!;
    const d = await reem.fixture(future.id);
    const result = { kind: "score" as const, home: 1, away: 0, decider: null };
    expect(
      await code(
        reem.enterFixtureResult({
          idempotencyKey: key(),
          fixtureId: future.id,
          version: d.version,
          result,
        }),
      ),
    ).toBe("failed_precondition");
    await reem.signIn({ email: "lina@elite.academy" });
    expect(await code(reem.fixture(future.id))).toBe("not_found");
    await reem.signIn({ email: "sara@elite.academy" });
    const fam = await reem.fixture(future.id);
    expect(fam.canEnterResult).toBe(false);
  });

  it("needs a penalty winner for a level cup tie", async () => {
    const c = await signedIn("reem@elite.academy");
    const cup = (await c.competitions()).find((x) => x.format === "cup")!;
    const semi = (await c.competition(cup.id)).rounds[1]!.fixtures.find((f) => f.ourSide)!;
    await c.rescheduleFixture({
      idempotencyKey: key(),
      fixtureId: semi.id,
      startsAt: new Date(NOW.getTime() - 2 * 3600_000).toISOString(),
    });
    const d = await c.fixture(semi.id);
    expect(
      await code(
        c.enterFixtureResult({
          idempotencyKey: key(),
          fixtureId: semi.id,
          version: d.version,
          result: { kind: "score", home: 1, away: 1, decider: null },
        }),
      ),
    ).toBe("invalid_argument");
    const ok = await c.enterFixtureResult({
      idempotencyKey: key(),
      fixtureId: semi.id,
      version: d.version,
      result: { kind: "score", home: 1, away: 1, decider: { home: 5, away: 4 } },
    });
    expect(ok.fixture.scoreLabel).toBe("1–1 (5–4 pens)");
  });

  it("records gala times, detects PBs and feeds performance tests", async () => {
    const c = await signedIn("reem@elite.academy");
    const gala = (await c.competitions()).find((x) => x.format === "gala")!;
    expect((await c.competition(gala.id)).standings!.length).toBe(4);
    const next = (await c.fixtures({ competitionId: gala.id, when: "upcoming" }))[0]!;
    await c.rescheduleFixture({
      idempotencyKey: key(),
      fixtureId: next.id,
      startsAt: new Date(NOW.getTime() - 4 * 3600_000).toISOString(),
    });
    await c.signIn({ email: "lina@elite.academy" });
    const d = await c.fixture(next.id);
    const zain = d.roster.find((r) => r.athleteId === "ath_zain")!;
    const card = c.world.enrollments.find(
      (e) => e.athleteId === "ath_zain" && e.teamId === "tea_swim" && !e.endedOn,
    )!;
    const pbTime = Math.round(((card.attributes.free50 as number) - 1.5) * 100) / 100;
    const us = (await c.competition(gala.id)).entries.find((e) => e.ours)!;
    const club = (await c.competition(gala.id)).entries.find((e) => !e.ours)!;
    const out = await c.enterFixtureResult({
      idempotencyKey: key(),
      fixtureId: next.id,
      version: d.version,
      swims: [
        {
          eventKey: "50_free",
          entryId: us.id,
          athleteId: zain.athleteId,
          swimmerName: zain.name,
          timeS: pbTime,
        },
        {
          eventKey: "50_free",
          entryId: club.id,
          athleteId: null,
          swimmerName: "Guest",
          timeS: pbTime + 1,
        },
      ],
    });
    expect(out.personalBests.map((p) => [p.athleteId, p.testKey])).toContainEqual([
      "ath_zain",
      "swim_50_free",
    ]);
    expect(out.fixture.swims.find((s) => s.athleteId === "ath_zain")).toMatchObject({
      place: 1,
      points: 9,
      pb: true,
    });
    const perf = await c.athletePerformance("ath_zain" as Id<"athlete">);
    expect(perf.tests.find((t) => t.test.key === "swim_50_free")!.best).toBe(pbTime);
    const sug = await c.pbSuggestions({ status: "pending", athleteId: "ath_zain" });
    expect(sug.some((s) => s.source === "gala" && s.to === pbTime)).toBe(true);
  });
});

describe("create competition", () => {
  it("generates a round robin and syncs our fixtures to the schedule", async () => {
    const c = await signedIn("reem@elite.academy");
    const before = c.world.events.length;
    const d = await c.createCompetition({
      idempotencyKey: key(),
      name: "Autumn Mini League",
      format: "league",
      sportKey: "football",
      ageGroup: "U12",
      organiser: "",
      startsOn: "2026-10-03",
      endsOn: null,
      doubleRoundRobin: false,
      entries: [
        { name: "U12 Girls", teamId: "tea_u12g" },
        { name: "Club A", teamId: null },
        { name: "Club B", teamId: null },
        { name: "Club C", teamId: null },
      ],
      firstFixtureAt: "2026-10-04T15:00:00.000Z",
      intervalDays: 7,
      durationMin: 60,
      venue: "Downtown Sports Park · Pitch 3",
    });
    expect(d.rounds.length).toBe(3);
    expect(d.rounds.flatMap((r) => r.fixtures).length).toBe(6);
    expect(c.world.events.length).toBe(before + 3);
    expect(d.standings!.every((r) => r.played === 0)).toBe(true);
  });

  it("refuses a gala for football and non-managers", async () => {
    const c = await signedIn("reem@elite.academy");
    const base = {
      name: "X",
      sportKey: "football" as const,
      ageGroup: "U10",
      organiser: "",
      startsOn: "2026-10-03",
      endsOn: null,
      doubleRoundRobin: false,
      entries: [
        { name: "U10", teamId: "tea_u10" as Id<"team"> },
        { name: "B", teamId: null },
      ],
      firstFixtureAt: "2026-10-04T15:00:00.000Z",
      intervalDays: 7,
      durationMin: 60,
      venue: "",
    };
    expect(
      await code(c.createCompetition({ idempotencyKey: key(), ...base, format: "gala" })),
    ).toBe("invalid_argument");
    await c.signIn({ email: "omar@elite.academy" });
    expect(
      await code(c.createCompetition({ idempotencyKey: key(), ...base, format: "league" })),
    ).toBe("permission_denied");
  });
});
