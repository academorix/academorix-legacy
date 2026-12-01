import { newPublicId } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { competitions as competition, player_development as development } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { idem } from "#lib/testing";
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

describe("lifecycle after creation (2.43)", () => {
  const score = { kind: "score" as const, home: 1, away: 0, decider: null };
  const three = (name: string) =>
    draft({
      name,
      doubleRoundRobin: false,
      entries: [
        { name: "U10 Boys", teamId: w.u10.id },
        { name: "Al Wasl Juniors", teamId: null },
        { name: "Marina Sharks", teamId: null },
      ],
    });
  const enter = (f: { id: string; version: number }) =>
    competition.enterFixtureResult(
      { idempotencyKey: idem(), fixtureId: f.id, version: f.version, result: score },
      { authData: w.owner },
    );
  type Fx = {
    id: string;
    version: number;
    status: string;
    home: { entryId: string };
    away: { entryId: string } | null;
  };
  const all = (d: { rounds: readonly { fixtures: readonly Fx[] }[] }) =>
    d.rounds.flatMap((r) => r.fixtures).filter((f) => f.away);
  const involves = (f: Fx, entryId: string) =>
    f.home.entryId === entryId || f.away?.entryId === entryId;

  it("withdraw: managers only, refused once the entry has played, cancels the rest", async () => {
    const d = await competition.createCompetition(three("Withdraw league"), {
      authData: w.owner,
    });
    const [, wasl, marina] = d.entries;
    await enter(all(d).find((f) => involves(f, wasl!.id) && !involves(f, marina!.id))!);
    const req = { idempotencyKey: idem(), id: d.competition.id, entryId: wasl!.id };
    expect(await code(competition.withdrawCompetitionEntry(req, { authData: w.coach }))).toBe(
      "permission_denied",
    );
    expect(await code(competition.withdrawCompetitionEntry(req, { authData: w.owner }))).toBe(
      "failed_precondition",
    );
    const out = await competition.withdrawCompetitionEntry(
      { idempotencyKey: idem(), id: d.competition.id, entryId: marina!.id },
      { authData: w.owner },
    );
    const theirs = all(out).filter((f) => involves(f, marina!.id));
    expect(theirs).toHaveLength(2);
    expect(theirs.every((f) => f.status === "cancelled")).toBe(true);
    expect(out.entries.find((e) => e.id === marina!.id)!.withdrawn).toBe(true);
    expect(out.standings!.find((r) => r.entryId === marina!.id)!.withdrawn).toBe(true);
    // Every other fixture was played, so the league is over.
    expect(out.competition.status).toBe("completed");
    // A second withdraw is a no-op.
    const again = await competition.withdrawCompetitionEntry(
      { idempotencyKey: idem(), id: d.competition.id, entryId: marina!.id },
      { authData: w.owner },
    );
    expect(again.entries.filter((e) => e.withdrawn)).toHaveLength(1);
  });

  it("a league completes when the last fixture is played or cancelled", async () => {
    const d = await competition.createCompetition(three("Completion league"), {
      authData: w.owner,
    });
    const [first, toCancel, last] = all(d);
    await enter(first!);
    const status = async () =>
      (await competition.competition({ id: d.competition.id }, { authData: w.owner })).competition
        .status;
    expect(await status()).toBe("active");
    const cancel = (fixtureId: string, who: AuthData) =>
      competition.cancelFixture({ idempotencyKey: idem(), fixtureId }, { authData: who });
    expect(await code(cancel(first!.id, w.owner))).toBe("failed_precondition");
    expect(await code(cancel(toCancel!.id, w.coach))).toBe("permission_denied");
    expect((await cancel(toCancel!.id, w.owner)).status).toBe("cancelled");
    expect(await status()).toBe("active");
    await enter(last!);
    expect(await status()).toBe("completed");
  });

  it("add entry: a running league appends rounds; a cup refuses", async () => {
    const d = await competition.createCompetition(three("Growing league"), { authData: w.owner });
    const out = await competition.addCompetitionEntry(
      { idempotencyKey: idem(), id: d.competition.id, name: "Sharjah Eagles", teamId: null },
      { authData: w.owner },
    );
    const added = out.entries.find((e) => e.name === "Sharjah Eagles")!;
    expect(all(out).filter((f) => involves(f, added.id))).toHaveLength(3);
    expect(out.rounds.length).toBe(d.rounds.length + 3);
    expect(
      await code(
        competition.addCompetitionEntry(
          { idempotencyKey: idem(), id: d.competition.id, name: "sharjah eagles", teamId: null },
          { authData: w.owner },
        ),
      ),
    ).toBe("invalid_argument");
    const cup = await competition.createCompetition(
      draft({ name: "Closed cup", format: "cup", doubleRoundRobin: false }),
      { authData: w.owner },
    );
    expect(
      await code(
        competition.addCompetitionEntry(
          { idempotencyKey: idem(), id: cup.competition.id, name: "Late", teamId: null },
          { authData: w.owner },
        ),
      ),
    ).toBe("failed_precondition");
  });

  it("tournament group stage: snake-drawn groups, round robin and a table per group (2.34)", async () => {
    const d = await competition.createCompetition(
      draft({
        name: "Group tournament",
        format: "tournament",
        doubleRoundRobin: false,
        groups: 2,
        entries: [
          { name: "U10 Boys", teamId: w.u10.id },
          { name: "Al Wasl Juniors", teamId: null },
          { name: "Marina Sharks", teamId: null },
          { name: "Sharjah Eagles", teamId: null },
        ],
      }),
      { authData: w.owner },
    );
    const groupOf = new Map(d.entries.map((e) => [e.id, e.group]));
    expect(d.entries.map((e) => e.group)).toEqual(["A", "B", "B", "A"]);
    // Two groups of two: one fixture each, never across groups.
    expect(all(d)).toHaveLength(2);
    for (const f of all(d)) expect(groupOf.get(f.home.entryId)).toBe(groupOf.get(f.away!.entryId));
    expect(d.standings!.map((r) => groupOf.get(r.entryId))).toEqual(["A", "A", "B", "B"]);
    // Positions count within each group.
    expect(d.standings!.every((r) => r.position <= 2)).toBe(true);
    const out = await competition.addCompetitionEntry(
      { idempotencyKey: idem(), id: d.competition.id, name: "Late Lions", teamId: null },
      { authData: w.owner },
    );
    const late = out.entries.find((e) => e.name === "Late Lions")!;
    expect(late.group).toBe("A");
    expect(all(out).filter((f) => involves(f, late.id))).toHaveLength(2);
    expect(
      await code(
        competition.createCompetition(draft({ format: "tournament", groups: 3 }), {
          authData: w.owner,
        }),
      ),
    ).toBe("invalid_argument");
  });

  it("archive: managers only, idempotent, hidden from the list, unplayed fixtures cancelled", async () => {
    const d = await competition.createCompetition(
      draft({ name: "Archive league", firstFixtureAt: past(-5), doubleRoundRobin: false }),
      { authData: w.owner },
    );
    const archive = (who: AuthData) =>
      competition.archiveCompetition(
        { idempotencyKey: idem(), id: d.competition.id },
        { authData: who },
      );
    expect(await code(archive(w.coach))).toBe("permission_denied");
    const out = await archive(w.owner);
    expect(out.competition.status).toBe("archived");
    expect(all(out).every((f) => f.status === "cancelled")).toBe(true);
    expect((await archive(w.owner)).competition.status).toBe("archived");
    const list = await competition.competitions({}, { authData: w.owner });
    expect(list.competitions.some((c) => c.id === d.competition.id)).toBe(false);
  });
});
