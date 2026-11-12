import { beforeAll, describe, expect, it } from "vitest";
import { competition } from "~encore/clients";

import { idem } from "../../lib/testing";
import { FixtureRow, LadderRow } from "./entities";
import { getOrm } from "./orm";
import { code, draftFor, past, world, type World } from "./test-world";

let w: World;
beforeAll(async () => {
  w = await world("isoa");
});

describe("competition isolation", () => {
  let B: World;
  let fixtureA: string;
  let compA: string;
  beforeAll(async () => {
    B = await world("cmpb");
    const d = await competition.createCompetition(draftFor(w, { name: "A only" }), {
      authData: w.owner,
    });
    compA = d.competition.id;
    fixtureA = d.rounds[0]!.fixtures[0]!.id;
  });

  it("list: tenant B sees none of A's competitions or fixtures", async () => {
    expect(
      (await competition.competitions({}, { authData: B.owner })).competitions.map((c) => c.id),
    ).not.toContain(compA);
    expect(
      (await competition.fixtures({}, { authData: B.owner })).fixtures.map((f) => f.id),
    ).not.toContain(fixtureA);
  });

  it("get / update: B on A's records is not_found", async () => {
    expect(await code(competition.competition({ id: compA }, { authData: B.owner }))).toBe(
      "not_found",
    );
    expect(await code(competition.fixture({ id: fixtureA }, { authData: B.owner }))).toBe(
      "not_found",
    );
    expect(
      await code(
        competition.rescheduleFixture(
          { idempotencyKey: idem(), fixtureId: fixtureA, startsAt: past(1) },
          { authData: B.owner },
        ),
      ),
    ).toBe("not_found");
    expect(
      await code(
        competition.enterFixtureResult(
          {
            idempotencyKey: idem(),
            fixtureId: fixtureA,
            version: 1,
            result: { kind: "score", home: 1, away: 0, decider: null },
          },
          { authData: B.owner },
        ),
      ),
    ).toBe("not_found");
  });

  it("RLS fail-closed and the ORM guard", async () => {
    const orm = await getOrm();
    const conn = orm.em.fork().getConnection();
    for (const t of [
      "competitions",
      "competition_entries",
      "fixtures",
      "comp_teams",
      "comp_athletes",
      "ladders",
      "ladder_players",
      "ladder_challenges",
    ])
      expect({ t, n: (await conn.execute(`SELECT count(*)::int AS n FROM ${t}`))[0]?.n }).toEqual({
        t,
        n: 0,
      });
    await expect(orm.em.fork().find(FixtureRow, {})).rejects.toThrow(/filter 'tenant'/);
    await expect(orm.em.fork().find(LadderRow, {})).rejects.toThrow(/filter 'tenant'/);
  });
});

describe("ladder isolation (row 2.34)", () => {
  let B: World;
  let ladderA: string;
  let challengerA: string;
  let defenderA: string;
  beforeAll(async () => {
    B = await world("ldrb");
    const d = await competition.createLadder(
      {
        idempotencyKey: idem(),
        name: "A ladder",
        sportKey: "football",
        athleteIds: w.u10.athletes.slice(0, 3),
      },
      { authData: w.owner },
    );
    ladderA = d.ladder.id;
    defenderA = d.players[0]!.id;
    challengerA = d.players[1]!.id;
  });

  it("list: tenant B sees none of A's ladders", async () => {
    expect(
      (await competition.ladders({}, { authData: B.owner })).ladders.map((l) => l.id),
    ).not.toContain(ladderA);
  });

  it("get / write: B on A's ladder is not_found; a client tenant id is never read", async () => {
    expect(await code(competition.ladder({ id: ladderA }, { authData: B.owner }))).toBe(
      "not_found",
    );
    expect(
      await code(
        competition.challengeLadderPlayer(
          { idempotencyKey: idem(), id: ladderA, challengerId: challengerA, defenderId: defenderA },
          { authData: B.owner },
        ),
      ),
    ).toBe("not_found");
    expect(
      await code(
        competition.archiveLadder({ idempotencyKey: idem(), id: ladderA }, { authData: B.owner }),
      ),
    ).toBe("not_found");
    // A is untouched.
    const still = await competition.ladder({ id: ladderA }, { authData: w.owner });
    expect(still.ladder.status).toBe("active");
    expect(still.challenges).toEqual([]);
  });
});
