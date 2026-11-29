import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { competition, config } from "~encore/clients";

import type { AuthData } from "../../../../../../lib/auth-data";
import { authAs, grant, idem } from "../../../../../../lib/testing";
import type { MatchEventsV1 } from "../../../infra/topics";
import { setMatchLiveSpyForTests, setMatchPublishSpyForTests } from "../events/match-events";
import { code, draftFor, world, type World } from "../../../__tests__/test-world";

/*
 * Match Day M1 (plan ai-full-scope §16): the event log. Idempotent sync, voids, full time into
 * the result once, the scorer permission, role-shaped live views, and every flag-off path
 * (not_found, no topic publish, no live notice). Flags are per-academy overrides, so nothing
 * races other test files.
 */

let w: World;
let fixtureId = "";
let version = 0;
let ourHome = true;
const published: MatchEventsV1[] = [];
const live: string[] = [];

const operator: AuthData = {
  ...authAs({ tenantID: null, name: "Platform Operator", operator: true }),
  secondFactor: "totp",
};
const flag = (key: string, value: boolean | null) =>
  config.setFlagOverride(
    { idempotencyKey: idem(), layer: "tenant", tenantId: w.tenantId, key, value, reason: "test" },
    { authData: operator },
  );

let n = 0;
const tap = (over: Record<string, unknown>) => ({
  clientEventId: `tap-${++n}`,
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
  w = await world("match");
  const d = await competition.createCompetition(draftFor(w, { name: "Match Day League" }), {
    authData: w.owner,
  });
  const f = d.rounds.flatMap((r) => r.fixtures).find((x) => x.team)!;
  fixtureId = f.id;
  version = f.version;
  ourHome = f.ourSide === "home";
  setMatchPublishSpyForTests((m) => published.push(m));
  setMatchLiveSpyForTests((a) => live.push(a));
});
afterEach(() => {
  published.length = 0;
  live.length = 0;
});
afterAll(async () => {
  setMatchPublishSpyForTests(null);
  setMatchLiveSpyForTests(null);
  for (const k of ["match.eventLog", "match.live", "match.fairMinutes"]) await flag(k, null);
});

describe("flags off", () => {
  it("match.eventLog off: every endpoint is not_found and nothing is published", async () => {
    await flag("match.eventLog", false);
    expect(await code(sync(w.coach, [tap({ kind: "kickoff", onPitch: [] })]))).toBe("not_found");
    expect(await code(competition.matchEventLog({ fixtureId }, { authData: w.coach }))).toBe(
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
    expect(await code(competition.matchLive({ fixtureId }, { authData: w.guardian }))).toBe(
      "not_found",
    );
    expect(published).toEqual([]);
    expect(live).toEqual([]);
  });

  it("match.live off: the log works, but no live notice and no live view", async () => {
    await flag("match.eventLog", true);
    await flag("match.live", false);
    await sync(w.coach, [tap({ kind: "note", noteText: "Warm-up done" })]);
    expect(published.map((m) => m.kind)).toEqual(["note"]);
    expect(live).toEqual([]);
    expect(await code(competition.matchLive({ fixtureId }, { authData: w.coach }))).toBe(
      "not_found",
    );
  });
});

describe("the log", () => {
  const [a, b, c, d] = [0, 1, 2, 3];
  beforeAll(async () => {
    await flag("match.eventLog", true);
    await flag("match.live", true);
    await flag("match.fairMinutes", true);
  });

  it("the scorer permission: a guardian and another team's coach can't record; a scorer grant can", async () => {
    expect(await code(sync(w.guardian, [tap({})]))).toBe("permission_denied");
    expect(await code(sync(w.otherCoach, [tap({})]))).toBe("not_found");
    const scorer = authAs({
      tenantID: w.tenantId,
      grants: [{ ...grant("x", u10Path()), role: null, permission: "competitions.match.score" }],
    });
    const r = await sync(scorer, [
      tap({ kind: "shot", side: "ours", athleteId: w.u10.athletes[a] }),
    ]);
    expect(r.canRecord).toBe(true);
    expect(r.canConfirm).toBe(false);
    // A scorer sees no coach's note text.
    expect(r.events.every((e) => e.noteText === null)).toBe(true);
  });

  it("the same clientEventId twice is one row; live notices go out per channel", async () => {
    const kick = tap({ kind: "kickoff", onPitch: w.u10.athletes.slice(0, 3) });
    const g = tap({
      kind: "goal",
      minute: 4,
      side: "ours",
      athleteId: w.u10.athletes[a],
      assistAthleteId: w.u10.athletes[b],
    });
    const first = await sync(w.coach, [kick, g]);
    const again = await sync(w.coach, [kick, g]);
    expect(again.events.filter((e) => e.clientEventId === g.clientEventId)).toHaveLength(1);
    expect(again.accepted).toEqual(expect.arrayContaining([kick.clientEventId, g.clientEventId]));
    expect(first.state).toMatchObject({ ours: 1, theirs: 0, phase: "live" });
    // The second sync added nothing: published once.
    expect(published.filter((m) => m.kind === "goal")).toHaveLength(1);
    expect(published.every((m) => !("name" in m) && !("noteText" in m))).toBe(true);
    expect(live).toContain("family");
  });

  it("rejects players outside the squad and named opponents", async () => {
    expect(
      await code(
        sync(w.coach, [tap({ kind: "goal", side: "ours", athleteId: w.u12.athletes[0] })]),
      ),
    ).toBe("invalid_argument");
    expect(
      await code(
        sync(w.coach, [tap({ kind: "goal", side: "theirs", athleteId: w.u10.athletes[a] })]),
      ),
    ).toBe("invalid_argument");
  });

  it("a void recomputes the score", async () => {
    const r = await sync(w.coach, [
      tap({ kind: "goal", minute: 9, side: "theirs" }),
      tap({ kind: "goal", minute: 12, side: "ours", athleteId: w.u10.athletes[c] }),
    ]);
    expect(r.state).toMatchObject({ ours: 2, theirs: 1 });
    const wrong = r.events.find((e) => e.kind === "goal" && e.athleteId === w.u10.athletes[c])!;
    const after = await competition.voidMatchEvent(
      { idempotencyKey: idem(), fixtureId, eventId: wrong.id },
      { authData: w.coach },
    );
    expect(after.state).toMatchObject({ ours: 1, theirs: 1 });
    expect(published.at(-1)).toMatchObject({ kind: "voided", eventId: wrong.id });
  });

  it("an injury flag never reaches the family view; medical staff see injuries only", async () => {
    await sync(w.coach, [
      tap({
        kind: "substitution",
        minute: 20,
        outAthleteId: w.u10.athletes[b],
        inAthleteId: w.u10.athletes[d],
      }),
      tap({ kind: "injury_flag", minute: 22, athleteId: w.u10.athletes[c] }),
      tap({ kind: "card", minute: 23, card: "yellow", athleteId: w.u10.athletes[d] }),
    ]);
    expect(live).toEqual(expect.arrayContaining(["staff", "medical"]));
    const fam = await competition.matchLive({ fixtureId }, { authData: w.guardian });
    expect(fam.role).toBe("family");
    expect(fam.opponent).toBeNull();
    expect(fam.injuries).toEqual([]);
    expect(fam.events).toEqual([]);
    expect(fam.fairMinutes).toBeNull();
    // Only the guardian's own child is named.
    const own = w.u10.athletes[a]!;
    expect(fam.goals.filter((g) => g.name !== null).every((g) => g.athleteId === own)).toBe(true);
    expect(fam.children.map((x) => x.athleteId)).toEqual([own]);
    const text = JSON.stringify(fam);
    for (const other of w.u10.athletes.slice(1)) expect(text).not.toContain(other);
    expect(text).not.toContain("Al Wasl");
    expect(text).not.toContain("Marina");
    expect(text).not.toContain("Sharjah");

    const medic = authAs({ tenantID: w.tenantId, grants: [grant("medical", rootPath())] });
    const med = await competition.matchLive({ fixtureId }, { authData: medic });
    expect(med.role).toBe("medical");
    expect(med.injuries.map((i) => i.athleteId)).toEqual([w.u10.athletes[c]]);
    expect(med.goals).toEqual([]);
    expect(med.events).toEqual([]);

    const staff = await competition.matchLive({ fixtureId }, { authData: w.coach });
    expect(staff.role).toBe("staff");
    expect(staff.opponent).not.toBeNull();
    expect(staff.fairMinutes?.rows.length).toBe(w.u10.athletes.length);
  });

  it("match.fairMinutes off: staff get no fair-minutes panel", async () => {
    await flag("match.fairMinutes", false);
    try {
      const staff = await competition.matchLive({ fixtureId }, { authData: w.coach });
      expect(staff.role).toBe("staff");
      expect(staff.fairMinutes).toBeNull();
    } finally {
      await flag("match.fairMinutes", true);
    }
  });

  it("full time fills the result once, under the version lock", async () => {
    expect(
      await code(
        competition.confirmFullTime(
          { idempotencyKey: idem(), fixtureId, version },
          { authData: w.coach },
        ),
      ),
    ).toBe("failed_precondition"); // no full time recorded yet
    await sync(w.coach, [
      tap({ kind: "period_end", minute: 30 }),
      tap({ kind: "kickoff", minute: 30, period: 2 }),
    ]);
    await sync(w.coach, [tap({ kind: "full_time", minute: 60, period: 2 })]);
    expect(
      await code(
        competition.confirmFullTime(
          { idempotencyKey: idem(), fixtureId, version: version + 5 },
          { authData: w.coach },
        ),
      ),
    ).toBe("aborted");
    expect(
      await code(
        competition.confirmFullTime(
          { idempotencyKey: idem(), fixtureId, version },
          { authData: w.guardian },
        ),
      ),
    ).toBe("permission_denied");
    const done = await competition.confirmFullTime(
      { idempotencyKey: idem(), fixtureId, version },
      { authData: w.coach },
    );
    expect(done.confirmed).toBe(true);
    expect(done.version).toBe(version + 1);
    const fx = await competition.fixture({ id: fixtureId }, { authData: w.owner });
    expect(fx.status).toBe("completed");
    expect(fx.result).toMatchObject(ourHome ? { home: 1, away: 1 } : { home: 1, away: 1 });
    expect(fx.scorers.map((s) => [s.athleteId, s.count])).toEqual([[w.u10.athletes[a], 1]]);
    expect(published.map((m) => m.kind)).toContain("full_time_confirmed");
    expect(
      await code(
        competition.confirmFullTime(
          { idempotencyKey: idem(), fixtureId, version: version + 1 },
          { authData: w.coach },
        ),
      ),
    ).toBe("failed_precondition");
    expect(await code(sync(w.coach, [tap({ kind: "note", noteText: "late" })]))).toBe(
      "failed_precondition",
    );
  });
});

/** The coach's grant sits on U10's team node. */
const u10Path = () => w.coach.grants[0]!.scopePath;
const rootPath = () => w.owner.grants[0]!.scopePath;
