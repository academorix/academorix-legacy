import { newPublicId } from "@academorix/db";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { competition, config } from "~encore/clients";

import type { AuthData } from "../../../../../../lib/auth-data";
import { authAs, idem } from "../../../../../../lib/testing";
import { auditRecorded } from "../../../../../../platform/audit/src/infra/topics";
import type { LadderDetailWire } from "../functions/wire";
import { code, draftFor, world, type World } from "../../../__tests__/test-world";

/*
 * V3: what a conversion of this service to a declaration (service.declaration.ts, actions and
 * queries) must not change, pinned on the hand-written endpoints BEFORE the move and run again
 * after it. For the 14 declarable endpoints (competition, createCompetition, rescheduleFixture,
 * createLadder, updateLadder, addLadderPlayer, reorderLadder, challengeLadderPlayer,
 * enterLadderResult, forfeitLadderChallenge, withdrawLadderChallenge, matchEventLog,
 * confirmFullTime, matchLive):
 *   - a write's idempotent replay: the same key twice gives the same answer, the write happens
 *     once (state unchanged by the replay, one audit line carrying that key);
 *   - the refusal of a caller without the right, with its code;
 *   - the audit action recorded;
 *   - a read's answer shape (the top-level keys).
 * Volatile fields (ids, times) are never compared across runs.
 */

let w: World;
const operator: AuthData = {
  ...authAs({ tenantID: null, name: "Platform Operator", operator: true }),
  secondFactor: "totp",
};
const flag = (key: string, value: boolean | null) =>
  config.setFlagOverride(
    { idempotencyKey: idem(), layer: "tenant", tenantId: w.tenantId, key, value, reason: "test" },
    { authData: operator },
  );

const spyAudit = () => vi.spyOn(auditRecorded, "publish");
let audit: ReturnType<typeof spyAudit>;
/** The audit lines recorded under one idempotency key: [action, target type]. */
const auditOf = (key: string) =>
  audit.mock.calls
    .map(([m]) => m)
    .filter((m) => m.idempotencyKey === key)
    .map((m) => [m.action, m.target.type]);

const keys = (o: object) => Object.keys(o).sort();

beforeAll(async () => {
  w = await world("decl");
  audit = spyAudit();
  for (const k of ["match.eventLog", "match.live", "match.fairMinutes"]) await flag(k, true);
});
afterAll(async () => {
  audit.mockRestore();
  for (const k of ["match.eventLog", "match.live", "match.fairMinutes"]) await flag(k, null);
});

describe("competition: create, read, reschedule", () => {
  let leagueId = "";
  let fixtureId = "";
  let fixtureVersion = 0;

  it("createCompetition: managers only; the replay returns the same answer and writes once", async () => {
    const d = draftFor(w, { name: "Order League" });
    expect(await code(competition.createCompetition(d, { authData: w.coach }))).toBe(
      "permission_denied",
    );
    expect(auditOf(d.idempotencyKey)).toEqual([]);
    const first = await competition.createCompetition(d, { authData: w.owner });
    const again = await competition.createCompetition(d, { authData: w.owner });
    expect(again).toEqual(first);
    leagueId = first.competition.id;
    expect(auditOf(d.idempotencyKey)).toEqual([["competition.saved", "competition"]]);
    const named = (await competition.competitions({}, { authData: w.owner })).competitions.filter(
      (c) => c.name === "Order League",
    );
    expect(named).toHaveLength(1);
    expect(keys(first)).toEqual(
      ["competition", "entries", "galaEvents", "rounds", "rules", "standings"].sort(),
    );
    const f = first.rounds.flatMap((r) => r.fixtures).find((x) => x.team)!;
    fixtureId = f.id;
    fixtureVersion = f.version;
  });

  it("competition: the read's answer shape; an unknown id is not_found", async () => {
    const d = await competition.competition({ id: leagueId }, { authData: w.owner });
    expect(keys(d)).toEqual(
      ["competition", "entries", "galaEvents", "rounds", "rules", "standings"].sort(),
    );
    expect(d.competition).toMatchObject({ id: leagueId, name: "Order League", format: "league" });
    expect(d.rounds).toHaveLength(6);
    expect(d.standings).toHaveLength(4);
    expect(d.rules.points).toBe("Win 3 · Draw 1 · Loss 0");
    expect(
      await code(
        competition.competition({ id: newPublicId("competition") }, { authData: w.owner }),
      ),
    ).toBe("not_found");
  });

  it("rescheduleFixture: managers only; the replay moves the fixture once", async () => {
    const key = idem();
    const body = { idempotencyKey: key, fixtureId, startsAt: "2031-03-04T10:00:00.000Z" };
    expect(await code(competition.rescheduleFixture(body, { authData: w.coach }))).toBe(
      "permission_denied",
    );
    expect(auditOf(key)).toEqual([]);
    const first = await competition.rescheduleFixture(
      { ...body, venue: "Pitch 9" },
      { authData: w.owner },
    );
    const again = await competition.rescheduleFixture(
      { ...body, venue: "Pitch 9" },
      { authData: w.owner },
    );
    expect(again).toEqual(first);
    expect(first.venue).toBe("Pitch 9");
    expect(first.version).toBe(fixtureVersion + 1);
    expect(first.startsAt).toBe("2031-03-04T10:00:00.000Z");
    const now = await competition.fixture({ id: fixtureId }, { authData: w.owner });
    expect(now.version).toBe(fixtureVersion + 1);
    expect(auditOf(key)).toEqual([["fixture.scheduled", "fixture"]]);
    expect(first.canManage).toBe(true);
    expect(keys(first)).toEqual(keys(now));
  });
});

describe("ladders", () => {
  let ladderId = "";
  let detail: LadderDetailWire;
  const ids = () => detail.players.map((p) => p.id);
  const guardianPlayer = () => detail.players.find((p) => p.athleteId === w.u10.athletes[0])!;
  const ladderKeys = ["canEnterResults", "challenges", "ladder", "players"];
  const rules = { challengeRange: 5, responseDays: 7, rematchDays: 0, maxOpen: 3, onWin: "swap" };

  it("createLadder: managers only; the replay returns the same answer and writes once", async () => {
    const body = {
      idempotencyKey: idem(),
      name: "Order Ladder",
      sportKey: "football",
      rules,
      athleteIds: w.u10.athletes.slice(0, 4),
    };
    expect(await code(competition.createLadder(body, { authData: w.coach }))).toBe(
      "permission_denied",
    );
    expect(auditOf(body.idempotencyKey)).toEqual([]);
    const first = await competition.createLadder(body, { authData: w.owner });
    const again = await competition.createLadder(body, { authData: w.owner });
    expect(again).toEqual(first);
    expect(keys(first)).toEqual(ladderKeys);
    expect(first.players.map((p) => p.position)).toEqual([1, 2, 3, 4]);
    expect(first.ladder).toMatchObject({ name: "Order Ladder", status: "active", rules });
    expect(auditOf(body.idempotencyKey)).toEqual([["ladder.saved", "ladder"]]);
    const mine = (await competition.ladders({}, { authData: w.owner })).ladders.filter(
      (l) => l.name === "Order Ladder",
    );
    expect(mine).toHaveLength(1);
    ladderId = first.ladder.id;
    detail = first;
  });

  it("updateLadder: managers only; the replay renames once (one version step)", async () => {
    const body = { idempotencyKey: idem(), id: ladderId, version: detail.ladder.version };
    expect(
      await code(competition.updateLadder({ ...body, name: "Nope" }, { authData: w.coach })),
    ).toBe("permission_denied");
    const first = await competition.updateLadder(
      { ...body, name: "Order Ladder II" },
      { authData: w.owner },
    );
    const again = await competition.updateLadder(
      { ...body, name: "Order Ladder II" },
      { authData: w.owner },
    );
    expect(again).toEqual(first);
    expect(first.ladder.name).toBe("Order Ladder II");
    expect(first.ladder.version).toBe(detail.ladder.version + 1);
    expect((await competition.ladder({ id: ladderId }, { authData: w.owner })).ladder.version).toBe(
      first.ladder.version,
    );
    expect(auditOf(body.idempotencyKey)).toEqual([["ladder.saved", "ladder"]]);
    // A stale version is refused (the optimistic lock).
    expect(
      await code(
        competition.updateLadder(
          { idempotencyKey: idem(), id: ladderId, version: detail.ladder.version, name: "Late" },
          { authData: w.owner },
        ),
      ),
    ).toBe("aborted");
    detail = first;
  });

  it("addLadderPlayer: managers only; the replay adds the player once, at the bottom", async () => {
    const body = { idempotencyKey: idem(), id: ladderId, athleteId: w.u10.athletes[4]! };
    expect(await code(competition.addLadderPlayer(body, { authData: w.coach }))).toBe(
      "permission_denied",
    );
    const first = await competition.addLadderPlayer(body, { authData: w.owner });
    const again = await competition.addLadderPlayer(body, { authData: w.owner });
    expect(again).toEqual(first);
    expect(first.players).toHaveLength(5);
    expect(first.players.at(-1)).toMatchObject({ athleteId: w.u10.athletes[4], position: 5 });
    expect(auditOf(body.idempotencyKey)).toEqual([["ladder.player_added", "ladder"]]);
    // The same player twice under a new key is refused.
    expect(
      await code(
        competition.addLadderPlayer({ ...body, idempotencyKey: idem() }, { authData: w.owner }),
      ),
    ).toBe("failed_precondition");
    detail = first;
  });

  it("reorderLadder: managers only; the replay re-seeds once and audits with the reason", async () => {
    const [p1, p2, ...rest] = ids();
    const body = {
      idempotencyKey: idem(),
      id: ladderId,
      version: detail.ladder.version,
      playerIds: [p2!, p1!, ...rest],
      reason: "New season seeding",
    };
    expect(await code(competition.reorderLadder(body, { authData: w.coach }))).toBe(
      "permission_denied",
    );
    const first = await competition.reorderLadder(body, { authData: w.owner });
    const again = await competition.reorderLadder(body, { authData: w.owner });
    expect(again).toEqual(first);
    expect(first.players.map((p) => p.id)).toEqual(body.playerIds);
    expect(first.ladder.version).toBe(detail.ladder.version + 1);
    expect(auditOf(body.idempotencyKey)).toEqual([["ladder.reordered", "ladder"]]);
    const line = audit.mock.calls
      .map(([m]) => m)
      .find((m) => m.idempotencyKey === body.idempotencyKey)!;
    expect(line.reason).toBe("New season seeding");
    detail = first;
  });

  it("challengeLadderPlayer: a guardian only for their own child; the replay opens one challenge", async () => {
    const o = ids();
    const own = guardianPlayer();
    const other = detail.players.find((p) => p.id !== own.id && p.position > 1)!;
    const above = detail.players.find((p) => p.position === other.position - 1)!;
    // The guardian may not challenge for somebody else's child.
    expect(
      await code(
        competition.challengeLadderPlayer(
          { idempotencyKey: idem(), id: ladderId, challengerId: other.id, defenderId: above.id },
          { authData: w.guardian },
        ),
      ),
    ).toBe("permission_denied");
    // Three challenges by the manager: to decide, to forfeit, to withdraw.
    const make = async (challengerId: string, defenderId: string) => {
      const body = { idempotencyKey: idem(), id: ladderId, challengerId, defenderId };
      const first = await competition.challengeLadderPlayer(body, { authData: w.owner });
      const again = await competition.challengeLadderPlayer(body, { authData: w.owner });
      expect(again).toEqual(first);
      expect(auditOf(body.idempotencyKey)).toEqual([
        ["ladder_challenge.created", "ladder_challenge"],
      ]);
      detail = first;
      return first.challenges.find(
        (c) => c.challengerId === challengerId && c.defenderId === defenderId,
      )!;
    };
    const before = detail.challenges.length;
    const c1 = await make(o[2]!, o[1]!);
    expect(c1).toMatchObject({ status: "open", challengerPosition: 3, defenderPosition: 2 });
    await make(o[4]!, o[3]!);
    await make(o[3]!, o[2]!);
    expect(detail.challenges).toHaveLength(before + 3);
    expect(detail.challenges.every((c) => c.status === "open")).toBe(true);
  });

  const open = (challengerPos: number) =>
    detail.challenges.find((c) => c.status === "open" && c.challengerPosition === challengerPos)!;

  it("enterLadderResult: scorers only; the replay decides the challenge once and moves the order once", async () => {
    const c = open(3);
    const body = {
      idempotencyKey: idem(),
      challengeId: c.id,
      version: c.version,
      result: { kind: "score", home: 2, away: 1, decider: null },
    };
    expect(await code(competition.enterLadderResult(body, { authData: w.guardian }))).toBe(
      "permission_denied",
    );
    const first = await competition.enterLadderResult(body, { authData: w.coach });
    const again = await competition.enterLadderResult(body, { authData: w.coach });
    expect(again).toEqual(first);
    const done = first.challenges.find((x) => x.id === c.id)!;
    expect(done).toMatchObject({ status: "played", winner: "challenger", version: c.version + 1 });
    // The challenger (3rd) took the defender's (2nd) place.
    expect(first.players.find((p) => p.id === c.challengerId)!.position).toBe(2);
    expect(first.players.find((p) => p.id === c.defenderId)!.position).toBe(3);
    expect(first.ladder.version).toBe(detail.ladder.version + 1);
    expect(auditOf(body.idempotencyKey)).toEqual([
      ["ladder_challenge.decided", "ladder_challenge"],
    ]);
    detail = first;
  });

  it("forfeitLadderChallenge: scorers only, a manager before the play-by date; the replay decides once", async () => {
    const c = open(5);
    const body = {
      idempotencyKey: idem(),
      challengeId: c.id,
      version: c.version,
      by: "challenger",
    };
    expect(await code(competition.forfeitLadderChallenge(body, { authData: w.guardian }))).toBe(
      "permission_denied",
    );
    // A coach (a scorer, not a manager) may not record a forfeit before the play-by date.
    expect(await code(competition.forfeitLadderChallenge(body, { authData: w.coach }))).toBe(
      "permission_denied",
    );
    expect(auditOf(body.idempotencyKey)).toEqual([]);
    const first = await competition.forfeitLadderChallenge(body, { authData: w.owner });
    const again = await competition.forfeitLadderChallenge(body, { authData: w.owner });
    expect(again).toEqual(first);
    // The challenger gave the match away: the defender keeps the place, no places move.
    expect(first.challenges.find((x) => x.id === c.id)).toMatchObject({
      status: "forfeited",
      winner: "defender",
    });
    expect(first.ladder.version).toBe(detail.ladder.version + 1);
    expect(auditOf(body.idempotencyKey)).toEqual([
      ["ladder_challenge.decided", "ladder_challenge"],
    ]);
    expect(
      await code(
        competition.forfeitLadderChallenge(
          { ...body, idempotencyKey: idem(), by: "nobody", version: c.version + 1 },
          { authData: w.owner },
        ),
      ),
    ).toBe("invalid_argument");
    detail = first;
  });

  it("withdrawLadderChallenge: the challenger or a manager; the replay withdraws once", async () => {
    const c = open(4);
    const body = { idempotencyKey: idem(), challengeId: c.id, version: c.version };
    // The guardian is not this challenger's guardian.
    expect(await code(competition.withdrawLadderChallenge(body, { authData: w.guardian }))).toBe(
      "permission_denied",
    );
    const first = await competition.withdrawLadderChallenge(body, { authData: w.owner });
    const again = await competition.withdrawLadderChallenge(body, { authData: w.owner });
    expect(again).toEqual(first);
    expect(first.challenges.find((x) => x.id === c.id)).toMatchObject({
      status: "withdrawn",
      version: c.version + 1,
    });
    // No places move on a withdrawal.
    expect(first.players.map((p) => p.id)).toEqual(detail.players.map((p) => p.id));
    expect(auditOf(body.idempotencyKey)).toEqual([
      ["ladder_challenge.withdrawn", "ladder_challenge"],
    ]);
    detail = first;
  });
});

describe("match day: log, live view, full time", () => {
  let fixtureId = "";
  let version = 0;
  let n = 0;
  const tap = (over: Record<string, unknown>) => ({
    clientEventId: `decl-${++n}`,
    kind: "note",
    minute: 0,
    period: 1,
    ...over,
  });
  const sync = (who: AuthData, events: Record<string, unknown>[]) =>
    competition.syncMatchEvents(
      { idempotencyKey: idem(), fixtureId, events: events as never },
      { authData: who },
    );

  beforeAll(async () => {
    const d = await competition.createCompetition(draftFor(w, { name: "Order Match League" }), {
      authData: w.owner,
    });
    const f = d.rounds.flatMap((r) => r.fixtures).find((x) => x.team)!;
    fixtureId = f.id;
    version = f.version;
    await sync(w.coach, [
      tap({ kind: "kickoff", onPitch: w.u10.athletes.slice(0, 3) }),
      tap({ kind: "goal", minute: 4, side: "ours", athleteId: w.u10.athletes[0] }),
    ]);
  });

  it("matchEventLog: the team's staff only; the answer shape", async () => {
    expect(await code(competition.matchEventLog({ fixtureId }, { authData: w.guardian }))).toBe(
      "permission_denied",
    );
    expect(await code(competition.matchEventLog({ fixtureId }, { authData: w.otherCoach }))).toBe(
      "not_found",
    );
    const log = await competition.matchEventLog({ fixtureId }, { authData: w.coach });
    expect(keys(log)).toEqual(
      ["canConfirm", "canRecord", "confirmed", "events", "fixtureId", "state", "version"].sort(),
    );
    expect(log).toMatchObject({
      fixtureId,
      version,
      confirmed: false,
      canRecord: true,
      canConfirm: true,
    });
    expect(log.state).toMatchObject({ ours: 1, theirs: 0, phase: "live" });
    expect(log.events.map((e) => e.kind)).toEqual(["kickoff", "goal"]);
  });

  it("matchLive: the role-shaped answer (staff, family), not_found for strangers", async () => {
    const staff = await competition.matchLive({ fixtureId }, { authData: w.coach });
    expect(keys(staff)).toEqual(
      [
        "children",
        "events",
        "fairMinutes",
        "fixtureId",
        "goals",
        "injuries",
        "opponent",
        "role",
        "state",
        "teamName",
      ].sort(),
    );
    expect(staff.role).toBe("staff");
    expect(staff.opponent).not.toBeNull();
    const fam = await competition.matchLive({ fixtureId }, { authData: w.guardian });
    expect(keys(fam)).toEqual(keys(staff));
    expect(fam.role).toBe("family");
    expect(fam.opponent).toBeNull();
    expect(fam.events).toEqual([]);
    expect(await code(competition.matchLive({ fixtureId }, { authData: w.otherCoach }))).toBe(
      "not_found",
    );
  });

  it("confirmFullTime: the team's coach only; the replay fills the result once", async () => {
    await sync(w.coach, [
      tap({ kind: "period_end", minute: 30 }),
      tap({ kind: "kickoff", minute: 30, period: 2 }),
    ]);
    await sync(w.coach, [tap({ kind: "full_time", minute: 60, period: 2 })]);
    const body = { idempotencyKey: idem(), fixtureId, version };
    expect(await code(competition.confirmFullTime(body, { authData: w.guardian }))).toBe(
      "permission_denied",
    );
    expect(auditOf(body.idempotencyKey)).toEqual([]);
    const first = await competition.confirmFullTime(body, { authData: w.coach });
    const again = await competition.confirmFullTime(body, { authData: w.coach });
    expect(again).toEqual(first);
    expect(first.confirmed).toBe(true);
    expect(first.version).toBe(version + 1);
    const fx = await competition.fixture({ id: fixtureId }, { authData: w.owner });
    expect(fx.status).toBe("completed");
    expect(fx.version).toBe(version + 1);
    expect(auditOf(body.idempotencyKey)).toEqual([["match.full_time_confirmed", "fixture"]]);
    // A new key on a confirmed match is refused.
    expect(
      await code(
        competition.confirmFullTime(
          { idempotencyKey: idem(), fixtureId, version: version + 1 },
          { authData: w.coach },
        ),
      ),
    ).toBe("failed_precondition");
  });

  it("the flag off: the three match endpoints answer not_found", async () => {
    await flag("match.eventLog", false);
    try {
      expect(await code(competition.matchEventLog({ fixtureId }, { authData: w.coach }))).toBe(
        "not_found",
      );
      expect(await code(competition.matchLive({ fixtureId }, { authData: w.coach }))).toBe(
        "not_found",
      );
      expect(
        await code(
          competition.confirmFullTime(
            { idempotencyKey: idem(), fixtureId, version },
            { authData: w.coach },
          ),
        ),
      ).toBe("not_found");
    } finally {
      await flag("match.eventLog", true);
    }
  });
});
