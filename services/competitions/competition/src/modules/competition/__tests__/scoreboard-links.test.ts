import { createHash } from "node:crypto";

import { withGlobal, withTenant } from "@academorix/db";
import type { MatchLogKind } from "@academorix/domain";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { competition, config } from "~encore/clients";

import type { AuthData } from "../../../../../../platform/service-kit/auth-data";
import { authAs, grant, idem } from "../../../../../../platform/service-kit/testing";
import { ScoreboardLinkRow, ScoreboardTokenRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import {
  limitedScoreboard,
  resolveScoreboard,
  SCOREBOARD_MISS_LIMIT,
} from "../actions/scoreboard-links";
import { code, draftFor, world, type World } from "../../../__tests__/test-world";
import type { PublicScoreboardWire } from "../functions/wire.function";

/*
 * L-C1 (ACA-1452): the public live scoreboard link. HIGH risk (children's names on a public
 * page), so every refusal path is pinned: the flags and the module off, who may share, the
 * public score rule (under 9, an unreadable age group, the hide-scores switch), expiry and revocation, another academy, the token never stored, the miss limit,
 * and above all that the public answer carries no personal data at all: no athlete id, name,
 * shirt number, card, substitution, injury flag or note, whatever the log holds.
 */

let w: World;
let other: World;
let futureFixture = "";
let pastFixture = "";

const operator: AuthData = {
  ...authAs({ tenantID: null, name: "Platform Operator", operator: true }),
  secondFactor: "totp",
};
const flag = (tenantId: string, key: string, value: boolean | null) =>
  config.setFlagOverride(
    { idempotencyKey: idem(), layer: "tenant", tenantId, key, value, reason: "test" },
    { authData: operator },
  );
const FLAGS = ["match.eventLog", "match.live", "match.scoreboardLink"];
const allOn = async (tenantId: string) => {
  for (const k of FLAGS) await flag(tenantId, k, true);
};

const create = (who: AuthData, fixtureId: string, over: Record<string, unknown> = {}) =>
  competition.createScoreboardLink(
    { idempotencyKey: idem(), fixtureId, ...over },
    { authData: who },
  );

let n = 0;
interface Tap {
  kind: MatchLogKind;
  minute?: number;
  period?: number;
  side?: "ours" | "theirs";
  athleteId?: string;
  assistAthleteId?: string;
  inAthleteId?: string;
  outAthleteId?: string;
  card?: "yellow" | "red";
  onPitch?: string[];
  noteText?: string;
}
const tap = (t: Tap) => ({
  clientEventId: `sb-${++n}`,
  minute: 0,
  period: 1,
  ...t,
});
const sync = (who: AuthData, fixtureId: string, events: Tap[]) =>
  competition.syncMatchEvents(
    { idempotencyKey: idem(), fixtureId, events: events.map(tap) },
    { authData: who },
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
  w = await world("sblink");
  other = await world("sblinkb");
  const d = await competition.createCompetition(draftFor(w, { name: "Scoreboard League" }), {
    authData: w.owner,
  });
  const ours = d.rounds.flatMap((r) => r.fixtures).filter((x) => x.team);
  const now = Date.now();
  futureFixture = ours.find((x) => new Date(x.endsAt).getTime() > now + 3_600_000)?.id ?? "";
  pastFixture = ours.find((x) => new Date(x.endsAt).getTime() < now - 86_400_000)?.id ?? "";
  if (!futureFixture || !pastFixture) throw new Error("test world: a future and a past fixture");
});

afterAll(async () => {
  for (const t of [w.tenantId, other.tenantId]) for (const k of FLAGS) await flag(t, k, null);
});

describe("off by default", () => {
  it("every member endpoint is not_found and nothing is stored", async () => {
    expect(await code(create(w.coach, futureFixture))).toBe("not_found");
    expect(
      await code(competition.scoreboardLinks({ fixtureId: futureFixture }, { authData: w.coach })),
    ).toBe("not_found");
    expect(
      await code(
        competition.revokeScoreboardLink(
          { idempotencyKey: idem(), id: "sbl_01JXXXXXXXXXXXXXXXXXXXXXXX" },
          { authData: w.coach },
        ),
      ),
    ).toBe("not_found");
    const rows = await withTenant(await getOrm(), { tenantID: w.tenantId }, (em) =>
      em.count(ScoreboardLinkRow, {}),
    );
    expect(rows).toBe(0);
  });

  it("match.scoreboardLink alone off: still not_found with the log and live view on", async () => {
    await flag(w.tenantId, "match.eventLog", true);
    await flag(w.tenantId, "match.live", true);
    expect(await code(create(w.coach, futureFixture))).toBe("not_found");
  });
});

describe("with the flags on", () => {
  let token = "";
  let linkId = "";

  beforeAll(async () => {
    await allOn(w.tenantId);
    await allOn(other.tenantId);
  });

  it("a coach of the team makes a link: a 43-character token and the landing's /live page", async () => {
    const r = await create(w.coach, futureFixture, { locale: "ar" });
    token = r.token;
    linkId = r.link.id;
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    // ACA-2952 u5: the token rides the fragment, never the path.
    expect(r.url).toMatch(new RegExp(`/ar/live#token=${token}$`));
    expect(r.link).toMatchObject({
      fixtureId: futureFixture,
      showOpponent: false,
      createdByYou: true,
    });
    expect(new Date(r.link.expiresAt).getTime()).toBeGreaterThan(Date.now());
  });

  it("only the token's SHA-256 is stored, never the token", async () => {
    const hash = createHash("sha256").update(token).digest("hex");
    const orm = await getOrm();
    const row = await withTenant(orm, { tenantID: w.tenantId }, (em) =>
      em.findOneOrFail(ScoreboardLinkRow, { id: linkId }),
    );
    expect(row.tokenHash).toBe(hash);
    expect(JSON.stringify(row)).not.toContain(token);
    const tok = await withGlobal(orm, (em) =>
      em.findOneOrFail(ScoreboardTokenRow, { tokenHash: hash }),
    );
    expect(String(tok.linkId)).toBe(linkId);
    expect(JSON.stringify(tok)).not.toContain(token);
  });

  it("the public page shows counts and team names, and no personal data whatever the log holds", async () => {
    const [a, b] = [w.u10.athletes[0] ?? "", w.u10.athletes[1] ?? ""];
    await sync(w.coach, futureFixture, [
      { kind: "kickoff", onPitch: [a, b] },
      { kind: "goal", side: "ours", minute: 12, athleteId: a, assistAthleteId: b },
      { kind: "card", side: "ours", minute: 20, athleteId: b, card: "yellow" },
      { kind: "injury_flag", minute: 25, athleteId: a },
      { kind: "substitution", minute: 30, inAthleteId: b, outAthleteId: a },
      { kind: "note", minute: 31, noteText: "P0 looks tired, press higher" },
      { kind: "goal", side: "theirs", minute: 40 },
    ]);
    const v = await resolveScoreboard(token);
    expect(v).toMatchObject({
      teamName: "U10 Boys",
      opponent: null,
      sportKey: "football",
      ours: 1,
      theirs: 1,
      phase: "live",
      scoresHidden: false,
    });
    expect(v?.goals).toEqual([
      { side: "ours", minute: 12, period: 1 },
      { side: "theirs", minute: 40, period: 1 },
    ]);
    const text = JSON.stringify(v);
    for (const forbidden of [
      a,
      b,
      "ath_",
      "P0",
      "P1",
      "U10Boys",
      "tired",
      "yellow",
      "injury",
      "usr_",
    ])
      expect({ forbidden, found: text.includes(forbidden) }).toEqual({ forbidden, found: false });
    expect(Object.keys(v ?? {}).sort()).toEqual(
      [
        "expiresAt",
        "goals",
        "minute",
        "opponent",
        "ours",
        "period",
        "phase",
        "scoresHidden",
        "sportKey",
        "startsAt",
        "teamName",
        "theirs",
      ].sort(),
    );
  });

  it("the public endpoint answers the same view without a session", async () => {
    const r = await competition.publicScoreboardLink({ token });
    expect(r.scoreboard?.teamName).toBe("U10 Boys");
    expect(r.scoreboard?.ours).toBe(1);
  });

  it("the other club's name only when the coach chose to show it", async () => {
    const r = await create(w.coach, futureFixture, { showOpponent: true });
    const v = await resolveScoreboard(r.token);
    expect(v?.opponent).not.toBeNull();
    expect(typeof v?.opponent).toBe("string");
    await competition.revokeScoreboardLink(
      { idempotencyKey: idem(), id: r.link.id },
      { authData: w.coach },
    );
  });

  it("the team's staff list the live links, never a token or a hash", async () => {
    const r = await competition.scoreboardLinks(
      { fixtureId: futureFixture },
      { authData: w.owner },
    );
    expect(r.canShare).toBe(true);
    expect(r.links.map((l) => l.id)).toContain(linkId);
    expect(JSON.stringify(r)).not.toContain(token);
    expect(JSON.stringify(r)).not.toMatch(/[0-9a-f]{64}/);
    expect(r.links.find((l) => l.id === linkId)?.createdByYou).toBe(false);
  });

  it("who may share: a guardian or another team's coach gets not_found; staff who only view get permission_denied", async () => {
    expect(await code(create(w.guardian, futureFixture))).toBe("not_found");
    expect(await code(create(w.otherCoach, futureFixture))).toBe("not_found");
    const viewer = authAs({
      tenantID: w.tenantId,
      grants: [{ ...grant("x", w.u10.path), role: null, permission: "teams.view" }],
    });
    expect(await code(create(viewer, futureFixture))).toBe("permission_denied");
    const scorer = authAs({
      tenantID: w.tenantId,
      grants: [{ ...grant("x", w.u10.path), role: null, permission: "competitions.match.score" }],
    });
    const r = await create(scorer, futureFixture);
    await competition.revokeScoreboardLink(
      { idempotencyKey: idem(), id: r.link.id },
      { authData: scorer },
    );
  });

  it("a match over for more than three hours gets no link; a bad ttl is refused", async () => {
    expect(await code(create(w.coach, pastFixture))).toBe("failed_precondition");
    expect(await code(create(w.coach, futureFixture, { ttlHours: 49 }))).toBe("invalid_argument");
    expect(await code(create(w.coach, futureFixture, { ttlHours: 0 }))).toBe("invalid_argument");
    expect(await code(create(w.coach, "fix_not_an_id"))).toBe("not_found");
  });

  it("at most five live links per match", async () => {
    const made: string[] = [];
    const live = await competition.scoreboardLinks(
      { fixtureId: futureFixture },
      { authData: w.coach },
    );
    for (let i = live.links.length; i < 5; i++)
      made.push((await create(w.coach, futureFixture)).link.id);
    await expect(create(w.coach, futureFixture)).rejects.toMatchObject({
      code: "failed_precondition",
    });
    for (const id of made)
      await competition.revokeScoreboardLink({ idempotencyKey: idem(), id }, { authData: w.coach });
  });

  it("an expired link reads as unavailable", async () => {
    const later = new Date(Date.now() + 49 * 3_600_000);
    expect(await resolveScoreboard(token, later)).toBeNull();
  });

  it("a team under 9: no new link, and an existing link shows no counts", async () => {
    await competition.syncTeam({ tenantId: w.tenantId, team: u10Team("U8") });
    try {
      expect(await code(create(w.coach, futureFixture))).toBe("failed_precondition");
      const v = await resolveScoreboard(token);
      expect(v).toMatchObject({ ours: null, theirs: null, scoresHidden: true, goals: [] });
    } finally {
      await competition.syncTeam({ tenantId: w.tenantId, team: u10Team("U12") });
    }
  });

  it("an unreadable age group (a birth year, a school year, a name): no link and no counts until shown by hand", async () => {
    try {
      for (const g of ["2019", "Year 3", "Lions"]) {
        await competition.syncTeam({ tenantId: w.tenantId, team: u10Team(g) });
        expect({ g, c: await code(create(w.coach, futureFixture)) }).toEqual({
          g,
          c: "failed_precondition",
        });
        expect({ g, v: await resolveScoreboard(token) }).toMatchObject({
          g,
          v: { ours: null, theirs: null, scoresHidden: true, goals: [] },
        });
      }
      // The academy chooses "show scores" for the team by hand: the website rule lets them show.
      await siteSwitches(false);
      expect(await resolveScoreboard(token)).toMatchObject({ scoresHidden: false });
      expect((await resolveScoreboard(token))?.ours).not.toBeNull();
    } finally {
      await competition.syncTeam({ tenantId: w.tenantId, team: u10Team("U12") });
    }
  });

  it("the academy's hide-scores switch: no new link, and an existing link shows no counts", async () => {
    await siteSwitches(true);
    try {
      expect(await code(create(w.coach, futureFixture))).toBe("failed_precondition");
      expect(await resolveScoreboard(token)).toMatchObject({
        ours: null,
        theirs: null,
        scoresHidden: true,
        goals: [],
      });
    } finally {
      await siteSwitches(false);
    }
    expect(await resolveScoreboard(token)).toMatchObject({ scoresHidden: false });
  });

  it("any flag switched off: the link reads as unavailable, and back on it reads again", async () => {
    for (const k of FLAGS) {
      await flag(w.tenantId, k, false);
      expect({ k, v: await resolveScoreboard(token) }).toEqual({ k, v: null });
      await flag(w.tenantId, k, true);
    }
    expect(await resolveScoreboard(token)).not.toBeNull();
  });

  it("another academy sees nothing and stops nothing", async () => {
    expect(await code(create(other.coach, futureFixture))).toBe("not_found");
    expect(
      await code(
        competition.scoreboardLinks({ fixtureId: futureFixture }, { authData: other.owner }),
      ),
    ).toBe("not_found");
    expect(
      await code(
        competition.revokeScoreboardLink(
          { idempotencyKey: idem(), id: linkId },
          {
            authData: other.owner,
          },
        ),
      ),
    ).toBe("not_found");
    expect(await resolveScoreboard(token)).not.toBeNull();
  });

  it("a guardian can't stop the coach's link; the coach can, once, and then it is gone", async () => {
    expect(
      await code(
        competition.revokeScoreboardLink(
          { idempotencyKey: idem(), id: linkId },
          {
            authData: w.guardian,
          },
        ),
      ),
    ).toBe("not_found");
    const key = idem();
    expect(
      await competition.revokeScoreboardLink(
        { idempotencyKey: key, id: linkId },
        { authData: w.coach },
      ),
    ).toEqual({ revoked: true });
    // a replay and a second stop change nothing
    expect(
      await competition.revokeScoreboardLink(
        { idempotencyKey: key, id: linkId },
        { authData: w.coach },
      ),
    ).toEqual({ revoked: true });
    expect(
      await competition.revokeScoreboardLink(
        { idempotencyKey: idem(), id: linkId },
        { authData: w.owner },
      ),
    ).toEqual({ revoked: true });
    expect(await resolveScoreboard(token)).toBeNull();
    expect((await competition.publicScoreboardLink({ token })).scoreboard).toBeNull();
  });

  it("an unknown or malformed token is null, the same answer as a revoked one", async () => {
    expect(await resolveScoreboard("x".repeat(43))).toBeNull();
    expect(await resolveScoreboard("short")).toBeNull();
    expect(await resolveScoreboard(`${"a".repeat(42)}/`)).toBeNull();
  });
});

describe("the miss limit", () => {
  let next = Math.floor(Math.random() * 250);
  const ip = () => `198.51.100.${next++ % 250}`;
  const miss = async () => null;

  it("an address that spends its misses is refused until the window ends; a hit never counts", async () => {
    const addr = ip();
    const now = Date.now();
    for (let i = 0; i < SCOREBOARD_MISS_LIMIT.max; i++)
      expect(await limitedScoreboard(`t${i}`, addr, miss, now)).toBeNull();
    await expect(limitedScoreboard("t", addr, miss, now)).rejects.toMatchObject({
      code: "resource_exhausted",
    });
    expect(
      await limitedScoreboard("t", addr, miss, now + SCOREBOARD_MISS_LIMIT.windowMs),
    ).toBeNull();
  });

  it("valid links never count against the address", async () => {
    const addr = ip();
    const now = Date.now();
    const view: PublicScoreboardWire = {
      teamName: "U10 Boys",
      opponent: null,
      sportKey: "football",
      startsAt: new Date(now).toISOString(),
      ours: 0,
      theirs: 0,
      phase: "not_started",
      period: 0,
      minute: 0,
      goals: [],
      scoresHidden: false,
      expiresAt: new Date(now + 3_600_000).toISOString(),
    };
    for (let i = 0; i < SCOREBOARD_MISS_LIMIT.max * 2; i++)
      expect(await limitedScoreboard("valid", addr, async () => view, now)).toBe(view);
  });
});
