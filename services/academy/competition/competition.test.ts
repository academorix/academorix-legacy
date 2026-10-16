import { newPublicId, withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { competition, development } from "~encore/clients";

import type { AuthData } from "../../lib/auth-data";
import { idem } from "../../lib/testing";
import { squadGuardians } from "./model";
import { getOrm } from "./orm";
import { code, draftFor, past, world, type World } from "./test-world";

/*
 * Ported from the retired fixture adapter's competition tests: fixture generation, sport-rule
 * validation, standings, knockout advancement, gala times → PBs (through development), and
 * tenant isolation. Read models are loaded through the internal sync endpoints.
 */

let w: World;
beforeAll(async () => {
  w = await world("cmpt");
});

const draft = (over: Record<string, unknown> = {}) => draftFor(w, over);

describe("competitions", () => {
  let leagueId: string;

  it("create: managers only; drafts validated against the sport", async () => {
    expect(await code(competition.createCompetition(draft(), { authData: w.coach }))).toBe(
      "permission_denied",
    );
    expect(
      await code(competition.createCompetition(draft({ format: "gala" }), { authData: w.owner })),
    ).toBe("invalid_argument");
    expect(
      await code(
        competition.createCompetition(draft({ entries: [{ name: "Only", teamId: w.u10.id }] }), {
          authData: w.owner,
        }),
      ),
    ).toBe("invalid_argument");
    expect(
      await code(
        competition.createCompetition(
          draft({
            entries: [
              { name: "Swim", teamId: w.swim.id },
              { name: "X", teamId: null },
            ],
          }),
          { authData: w.owner },
        ),
      ),
    ).toBe("invalid_argument");
  });

  it("a double round robin of 4: 6 rounds, 12 fixtures, 6 ours", async () => {
    const d = await competition.createCompetition(draft(), { authData: w.owner });
    leagueId = d.competition.id;
    expect(d.rounds).toHaveLength(6);
    expect(d.rounds.flatMap((r) => r.fixtures)).toHaveLength(12);
    expect(d.rounds.flatMap((r) => r.fixtures).filter((f) => f.team)).toHaveLength(6);
    expect(d.rules.points).toBe("Win 3 · Draw 1 · Loss 0");
    expect(d.standings).toHaveLength(4);
  });

  it("results: validated, scorers ≤ score, optimistic lock, standings follow", async () => {
    const fx = (
      await competition.fixtures({ competitionId: leagueId, oursOnly: true }, { authData: w.owner })
    ).fixtures;
    const f = fx[0]!;
    const ourSide = f.ourSide === "home" ? "home" : "away";
    const enter = (who: AuthData, body: Record<string, unknown>) =>
      competition.enterFixtureResult(
        { idempotencyKey: idem(), fixtureId: f.id, version: f.version, ...body },
        { authData: who },
      );
    const score = (ours: number, theirs: number) =>
      ourSide === "home"
        ? { kind: "score", home: ours, away: theirs, decider: null }
        : { kind: "score", home: theirs, away: ours, decider: null };
    expect(await code(enter(w.otherCoach, { result: score(2, 1) }))).toBe("not_found");
    expect(
      await code(enter(w.coach, { result: { kind: "sets", sets: [{ home: 6, away: 1 }] } })),
    ).toBe("invalid_argument");
    expect(
      await code(
        enter(w.coach, {
          result: score(1, 0),
          scorers: [{ athleteId: w.u10.athletes[0]!, count: 2 }],
        }),
      ),
    ).toBe("invalid_argument");
    expect(
      await code(
        enter(w.coach, {
          result: score(1, 0),
          scorers: [{ athleteId: w.u12.athletes[0]!, count: 1 }],
        }),
      ),
    ).toBe("invalid_argument");
    const out = await enter(w.coach, {
      result: score(2, 1),
      scorers: [{ athleteId: w.u10.athletes[0]!, count: 2 }],
    });
    expect(out.fixture.outcome).toBe("win");
    expect(out.fixture.scorers[0]!.name).toBe("P0 U10Boys");
    expect(await code(enter(w.coach, { result: score(3, 1) }))).toBe("aborted");
    const d = await competition.competition({ id: leagueId }, { authData: w.owner });
    const ours = d.standings!.find((r) => r.ours)!;
    expect(ours).toMatchObject({ played: 1, won: 1, points: 3, position: 1 });
    expect(d.competition.ourPosition).toBe(1);
  });

  it("future fixtures can't take a result; managers reschedule", async () => {
    const d = await competition.createCompetition(
      draft({ name: "Future league", firstFixtureAt: past(-10), doubleRoundRobin: false }),
      { authData: w.owner },
    );
    const f = d.rounds[0]!.fixtures.find((x) => x.team)!;
    expect(
      await code(
        competition.enterFixtureResult(
          {
            idempotencyKey: idem(),
            fixtureId: f.id,
            version: f.version,
            result: { kind: "score", home: 1, away: 0, decider: null },
          },
          { authData: w.coach },
        ),
      ),
    ).toBe("failed_precondition");
    expect(
      await code(
        competition.rescheduleFixture(
          { idempotencyKey: idem(), fixtureId: f.id, startsAt: past(-12) },
          { authData: w.coach },
        ),
      ),
    ).toBe("permission_denied");
    const moved = await competition.rescheduleFixture(
      { idempotencyKey: idem(), fixtureId: f.id, startsAt: past(-12), venue: "Pitch 2" },
      { authData: w.owner },
    );
    expect(moved.venue).toBe("Pitch 2");
    expect(moved.version).toBe(f.version + 1);
  });

  it("cup: level ties need the decider; the next round is drawn when decided", async () => {
    const d = await competition.createCompetition(
      draft({
        name: "Cup",
        format: "cup",
        doubleRoundRobin: false,
        entries: [
          { name: "Top seed", teamId: null },
          { name: "U12 Girls", teamId: w.u12.id },
          { name: "Third", teamId: null },
          { name: "Fourth", teamId: null },
        ],
      }),
      { authData: w.owner },
    );
    expect(d.standings).toBeNull();
    expect(d.rules.decider).toBe("Penalties");
    const r1 = d.rounds[0]!.fixtures;
    expect(r1).toHaveLength(2);
    for (const f of r1) {
      expect(
        await code(
          competition.enterFixtureResult(
            {
              idempotencyKey: idem(),
              fixtureId: f.id,
              version: f.version,
              result: { kind: "score", home: 1, away: 1, decider: null },
            },
            { authData: w.owner },
          ),
        ),
      ).toBe("invalid_argument");
      await competition.enterFixtureResult(
        {
          idempotencyKey: idem(),
          fixtureId: f.id,
          version: f.version,
          result: { kind: "score", home: 1, away: 1, decider: { home: 4, away: 3 } },
        },
        { authData: w.owner },
      );
    }
    const after = await competition.competition({ id: d.competition.id }, { authData: w.owner });
    expect(after.rounds).toHaveLength(2);
    expect(after.rounds[1]!.label).toBe("Final");
    expect(after.rounds[0]!.fixtures[0]!.scoreLabel).toBe("1–1 (4–3 pens)");
  });

  it("gala: times place and score; our swimmers' PBs come back from development", async () => {
    const d = await competition.createCompetition(
      draft({
        name: "Gala",
        format: "gala",
        sportKey: "swimming",
        doubleRoundRobin: false,
        galaEvents: ["50_free"],
        entries: [
          { name: "Swim Squad", teamId: w.swim.id },
          { name: "Hamilton Aquatics", teamId: null },
        ],
      }),
      { authData: w.owner },
    );
    const [ourEntry, theirEntry] = d.entries;
    const f = d.rounds[0]!.fixtures[0]!;
    // a first time is a baseline
    await development.recordGalaTimes(
      {
        teamId: w.swim.id,
        title: "earlier",
        date: past(60),
        rows: [{ athleteId: w.swim.athletes[0]!, testKey: "swim_50_free", value: 41 }],
      },
      { authData: w.owner },
    );
    const out = await competition.enterFixtureResult(
      {
        idempotencyKey: idem(),
        fixtureId: f.id,
        version: f.version,
        swims: [
          {
            eventKey: "50_free",
            entryId: ourEntry!.id,
            athleteId: w.swim.athletes[0]!,
            swimmerName: "P0",
            timeS: 39.5,
          },
          {
            eventKey: "50_free",
            entryId: ourEntry!.id,
            athleteId: w.swim.athletes[1]!,
            swimmerName: "P1",
            timeS: null,
          },
          {
            eventKey: "50_free",
            entryId: theirEntry!.id,
            athleteId: null,
            swimmerName: "Rival",
            timeS: 38.2,
          },
        ],
      },
      { authData: w.owner },
    );
    expect(out.personalBests).toHaveLength(1);
    expect(out.fixture.swims.find((s) => s.athleteId === w.swim.athletes[0])).toMatchObject({
      place: 2,
      pb: true,
    });
    expect(out.fixture.swims.find((s) => s.swimmerName === "Rival")!.place).toBe(1);
    const table = (await competition.competition({ id: d.competition.id }, { authData: w.owner }))
      .standings!;
    expect(table[0]!.name).toBe("Hamilton Aquatics");
    expect(table[0]!.firstPlaces).toBe(1);
  });

  it("families see only their child's teams' fixtures, with no squad names", async () => {
    const fam = await competition.fixtures({}, { authData: w.guardian });
    expect(fam.fixtures.length).toBeGreaterThan(0);
    expect(fam.fixtures.every((f) => f.team?.id === w.u10.id)).toBe(true);
    const detail = await competition.fixture({ id: fam.fixtures[0]!.id }, { authData: w.guardian });
    expect(detail.roster).toEqual([]);
    expect(detail.canEnterResult).toBe(false);
    // …and the server refuses a family's result, whatever the client shows.
    expect(
      await code(
        competition.enterFixtureResult(
          {
            idempotencyKey: idem(),
            fixtureId: detail.id,
            version: detail.version,
            result: { kind: "score", home: 1, away: 0, decider: null },
          },
          { authData: w.guardian },
        ),
      ),
    ).toMatch(/^(permission_denied|not_found)$/);
  });

  it("a result's recipients are the guardians of the team's active squad, nobody else's", async () => {
    const inTenant = async (teamId: string) =>
      withTenant(await getOrm(), { tenantID: w.tenantId }, (em) => squadGuardians(em, teamId));
    expect(await inTenant(w.u10.id)).toEqual([w.guardian.userID]);
    expect(await inTenant(w.u12.id)).toEqual([]);
  });

  it("scheduling links the match event back", async () => {
    const f = (
      await competition.fixtures({ competitionId: leagueId, oursOnly: true }, { authData: w.owner })
    ).fixtures[1]!;
    const eventId = newPublicId("event");
    await competition.linkFixtureEvent({
      tenantId: w.tenantId,
      fixtureId: f.id,
      eventId,
      lineupId: "lnp_x",
    });
    const d = await competition.fixture({ id: f.id }, { authData: w.owner });
    expect(d.eventId).toBe(eventId);
    expect(d.lineupId).toBe("lnp_x");
  });
});
