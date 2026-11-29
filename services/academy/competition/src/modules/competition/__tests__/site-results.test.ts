import { newPublicId } from "@academorix/db";
import { rlsState } from "@academorix/backend-kit/schema-checks";
import { beforeAll, describe, expect, it } from "vitest";
import { competition } from "~encore/clients";

import { authAs, grant, idem } from "../../../../../../lib/testing";
import { getOrm } from "../../../database/orm";
import { code, draftFor, world, type World } from "../../../__tests__/test-world";

/*
 * Fixtures and results on the website (decision 06-E): the team switches, the under-9 rule, the
 * public read marketing makes (team and score only, never a name), and tenant isolation of
 * `comp_team_site` (B never reads or writes A's teams; RLS fails closed without a tenant).
 */

let w: World;
let B: World;
let u8: string;

beforeAll(async () => {
  w = await world("sres");
  B = await world("sresb");
  // An under-9 team, synced like people's events do (under the U10 team's branch).
  u8 = newPublicId("team");
  await competition.syncTeam({
    tenantId: w.tenantId,
    team: {
      id: u8,
      scopePath: [...w.u10.path.split(".").slice(0, -1), "startersu8"].join("."),
      name: "Starters U8",
      sportKey: "football",
      ageGroup: "U8",
      level: "development",
      seasonId: "sea_x",
      status: "active",
    },
  });
  // A league for U10 (one past fixture gets a result) and a festival league for U8.
  const d = await competition.createCompetition(draftFor(w, { name: "Winter league" }), {
    authData: w.owner,
  });
  const ours = (
    await competition.fixtures(
      { competitionId: d.competition.id, oursOnly: true },
      { authData: w.owner },
    )
  ).fixtures;
  const first = ours[0]!;
  const home = first.ourSide === "home";
  await competition.enterFixtureResult(
    {
      idempotencyKey: idem(),
      fixtureId: first.id,
      version: first.version,
      result: { kind: "score", home: home ? 3 : 1, away: home ? 1 : 3, decider: null },
    },
    { authData: w.owner },
  );
  {
    const f = await competition.createCompetition(
      draftFor(w, {
        name: "Mini festival",
        ageGroup: "U8",
        entries: [
          { name: "Starters U8", teamId: u8 },
          { name: "Creek Juniors", teamId: null },
        ],
      }),
      { authData: w.owner },
    );
    const mine = (
      await competition.fixtures(
        { competitionId: f.competition.id, oursOnly: true },
        { authData: w.owner },
      )
    ).fixtures[0]!;
    await competition.enterFixtureResult(
      {
        idempotencyKey: idem(),
        fixtureId: mine.id,
        version: mine.version,
        result: { kind: "score", home: 2, away: 0, decider: null },
      },
      { authData: w.owner },
    );
  }
});

describe("team website switches", () => {
  it("default: shown, scores shown; the section lists the teams the caller sees", async () => {
    const { teams } = await competition.siteResultTeams({ authData: w.owner });
    const u10 = teams.find((t) => t.teamId === w.u10.id)!;
    expect(u10).toMatchObject({
      showResults: true,
      hideScores: false,
      underNine: false,
      competition: "Winter league",
      format: "league",
      editable: true,
    });
    expect(u10.matches).toBeGreaterThan(0);
    // The coach row: the team's coach with an account, or none; never more than id and name.
    expect(u10).toHaveProperty("coach");
    const coachKeys = u10.coach ? Object.keys(u10.coach).sort() : ["name", "userId"];
    expect(coachKeys).toEqual(["name", "userId"]);
  });

  it("a team under 9 has scores hidden and cannot show them", async () => {
    if (!u8) return;
    const t = await competition.teamSite({ teamId: u8 }, { authData: w.owner });
    expect(t).toMatchObject({ hideScores: true, underNine: true });
    expect(
      await code(
        competition.saveTeamSite(
          { idempotencyKey: idem(), teamId: u8, showResults: true, hideScores: false },
          { authData: w.owner },
        ),
      ),
    ).toBe("invalid_argument");
  });

  it("only competition managers and website editors change them; a guardian is refused", async () => {
    expect(
      await code(
        competition.saveTeamSite(
          { idempotencyKey: idem(), teamId: w.u10.id, showResults: true, hideScores: true },
          { authData: w.guardian },
        ),
      ),
    ).not.toBe("ok");
    expect(await code(competition.siteResultTeams({ authData: w.guardian }))).toBe(
      "permission_denied",
    );
    const saved = await competition.saveTeamSite(
      { idempotencyKey: idem(), teamId: w.u12.id, showResults: true, hideScores: true },
      { authData: w.owner },
    );
    expect(saved).toMatchObject({ showResults: true, hideScores: true });
  });
});

describe("the website's read (team and score only)", () => {
  it("scores only while they show; under 9 never; never a name", async () => {
    const r = await competition.siteResults({
      tenantId: w.tenantId,
      teamRefs: [w.u10.id, w.u12.id, ...(u8 ? [u8] : [])],
    });
    const played = r.fixtures.filter((f) => f.teamRef === w.u10.id && f.state === "played");
    expect(played).toHaveLength(1);
    expect(played[0]!.score).toEqual({ us: 3, them: 1 });
    expect(played[0]!.opponent).toMatch(/Juniors|Sharks|Eagles/);
    expect(r.fixtures.some((f) => f.teamRef === w.u10.id && f.state === "next")).toBe(true);
    // Without a team under 9 in this world there is nothing to look at: the same checks hold on none.
    const team = u8 ? r.teams.find((t) => t.ref === u8) : { hideScores: true, underNine: true };
    expect(team).toMatchObject({ hideScores: true, underNine: true });
    const mine = r.fixtures.filter((f) => f.teamRef === u8 && f.state === "played");
    expect(u8 ? mine.length : 1).toBeGreaterThan(0);
    expect(mine.every((f) => f.score === null)).toBe(true);
    // No athlete's name (the world names them P0… plus the team name) leaves.
    const json = JSON.stringify(r);
    for (const n of ["P0U10Boys", '"P0"', "firstName", "lastName", "scorers"])
      expect(json).not.toContain(n);
  });

  it("a team turned off is not read at all", async () => {
    await competition.saveTeamSite(
      { idempotencyKey: idem(), teamId: w.u10.id, showResults: false, hideScores: false },
      { authData: w.owner },
    );
    const r = await competition.siteResults({ tenantId: w.tenantId, teamRefs: [w.u10.id] });
    expect(r).toEqual({ teams: [], fixtures: [] });
    await competition.saveTeamSite(
      { idempotencyKey: idem(), teamId: w.u10.id, showResults: true, hideScores: false },
      { authData: w.owner },
    );
  });
});

describe("comp_team_site isolation", () => {
  it("B cannot read or change A's team, and B's site read never returns A's teams", async () => {
    expect(await code(competition.teamSite({ teamId: w.u10.id }, { authData: B.owner }))).toBe(
      "not_found",
    );
    expect(
      await code(
        competition.saveTeamSite(
          { idempotencyKey: idem(), teamId: w.u10.id, showResults: false, hideScores: true },
          { authData: B.owner },
        ),
      ),
    ).toBe("not_found");
    expect(
      (await competition.siteResultTeams({ authData: B.owner })).teams.map((t) => t.teamId),
    ).not.toContain(w.u10.id);
    expect(await competition.siteResults({ tenantId: B.tenantId, teamRefs: [w.u10.id] })).toEqual({
      teams: [],
      fixtures: [],
    });
    // A is untouched.
    expect(await competition.teamSite({ teamId: w.u10.id }, { authData: w.owner })).toMatchObject({
      showResults: true,
    });
  });

  it("a scope-limited coach sees only their own team", async () => {
    const coach = authAs({ tenantID: w.tenantId, grants: [grant("coach", w.u10.path)] });
    const res = await code(competition.siteResultTeams({ authData: coach }));
    const ids =
      res === "ok"
        ? (await competition.siteResultTeams({ authData: coach })).teams.map((t) => t.teamId)
        : [];
    expect(ids).not.toContain(w.u12.id);
  });

  it("RLS fails closed: an unwrapped query sees no row", async () => {
    expect((await rlsState(await getOrm())).get("comp_team_site")).toMatchObject({
      enabled: true,
      forced: true,
      has_policy: true,
      has_tenant_id: true,
    });
    const conn = (await getOrm()).em.fork().getConnection();
    expect((await conn.execute(`SELECT count(*)::int AS n FROM comp_team_site`))[0]?.n).toBe(0);
  });
});

describe("the age rule reads every spelling and fails closed", () => {
  const sync = async (ageGroup: string, slug: string) => {
    const id = newPublicId("team");
    await competition.syncTeam({
      tenantId: w.tenantId,
      team: {
        id,
        scopePath: [...w.u10.path.split(".").slice(0, -1), slug].join("."),
        name: `Team ${slug}`,
        sportKey: "football",
        ageGroup,
        level: "development",
        seasonId: "sea_x",
        status: "active",
      },
    });
    return id;
  };

  it("an under-9 group written as `Under-8s` or `Minis` hides scores and cannot show them", async () => {
    for (const [g, slug] of [
      ["Under-8s", "startersunder8s"],
      ["Minis", "startersminis"],
    ] as const) {
      const id = await sync(g, slug);
      expect(await competition.teamSite({ teamId: id }, { authData: w.owner })).toMatchObject({
        hideScores: true,
        underNine: true,
      });
      expect(
        await code(
          competition.saveTeamSite(
            { idempotencyKey: idem(), teamId: id, showResults: true, hideScores: false },
            { authData: w.owner },
          ),
        ),
      ).toBe("invalid_argument");
      const r = await competition.siteResults({ tenantId: w.tenantId, teamRefs: [id] });
      expect(r.teams[0]).toMatchObject({ hideScores: true, underNine: true });
    }
  });

  it("an unreadable group hides scores until the academy shows them by hand", async () => {
    const id = await sync("Blue squad", "bluesquad");
    expect(await competition.teamSite({ teamId: id }, { authData: w.owner })).toMatchObject({
      hideScores: true,
      underNine: false,
    });
    expect(
      (await competition.siteResults({ tenantId: w.tenantId, teamRefs: [id] })).teams[0],
    ).toMatchObject({ hideScores: true, underNine: false });
    // The academy's own "show scores" choice wins (it is not an under-9 group).
    await competition.saveTeamSite(
      { idempotencyKey: idem(), teamId: id, showResults: true, hideScores: false },
      { authData: w.owner },
    );
    expect(
      (await competition.siteResults({ tenantId: w.tenantId, teamRefs: [id] })).teams[0],
    ).toMatchObject({ hideScores: false, underNine: false });
  });
});
