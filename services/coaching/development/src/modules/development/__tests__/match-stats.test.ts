import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { competition, config, development } from "~encore/clients";

import {
  draftFor,
  world,
  type World,
} from "../../../../../../academy/competition/src/__tests__/test-world";
import type { MatchEventsV1 } from "../../../../../../academy/competition/src/infra/topics";
import type { AuthData } from "../../../../../../lib/auth-data";
import { authAs, idem } from "../../../../../../lib/testing";
import { onMatchEvents } from "../listeners/match-stats";

/*
 * Real-time profiles (plan ai-full-scope §16): development's match-events subscriber. Stats come
 * from competition's log (recomputed on each message), milestones are awarded once at the
 * confirmed full time, and the PlayerCard extras carry the season totals. Flag off: a no-op.
 * Flags are per-academy overrides, so nothing races other test files.
 */

let w: World;
let fixtureId = "";
let version = 0;
let n = 0;

const operator: AuthData = {
  ...authAs({ tenantID: null, name: "Platform Operator", operator: true }),
  secondFactor: "totp",
};
const flag = (key: string, value: boolean | null) =>
  config.setFlagOverride(
    { idempotencyKey: idem(), layer: "tenant", tenantId: w.tenantId, key, value, reason: "test" },
    { authData: operator },
  );
const tap = (over: Record<string, unknown>) => ({
  clientEventId: `dev-${++n}`,
  kind: "note",
  minute: 0,
  period: 1,
  ...over,
});
const sync = (events: Record<string, unknown>[]) =>
  competition.syncMatchEvents(
    { idempotencyKey: idem(), fixtureId, events: events as never },
    { authData: w.coach },
  );
const msg = (kind: MatchEventsV1["kind"], athleteId: string | null = null): MatchEventsV1 => ({
  version: 1,
  dedupeKey: `${kind}:${++n}`,
  tenantId: w.tenantId,
  fixtureId,
  teamId: w.u10.id,
  scopePath: "root",
  eventId: null,
  kind,
  side: kind === "goal" ? "ours" : null,
  athleteId,
  occurredAt: new Date().toISOString(),
});

beforeAll(async () => {
  w = await world("matchstats");
  const d = await competition.createCompetition(draftFor(w, { name: "Stats League" }), {
    authData: w.owner,
  });
  const f = d.rounds.flatMap((r) => r.fixtures).find((x) => x.team)!;
  fixtureId = f.id;
  version = f.version;
  await flag("match.eventLog", true);
});
afterAll(async () => {
  for (const k of ["match.eventLog", "match.realtimeProfiles"]) await flag(k, null);
});

describe("development match-events subscriber", () => {
  it("match.realtimeProfiles off: a no-op (nothing read, nothing written)", async () => {
    const [a, b, c] = w.u10.athletes;
    await sync([
      tap({ kind: "kickoff", onPitch: [a, b, c] }),
      tap({ kind: "goal", minute: 3, side: "ours", athleteId: a, assistAthleteId: b }),
    ]);
    const out = await onMatchEvents(msg("goal", a!));
    expect(out).toMatchObject({ skipped: true, athletes: [], milestones: [] });
    const extras = await development.playerCardExtras({ athleteId: a! }, { authData: w.coach });
    expect(extras.season).toBeNull();
  });

  it("stats from events: appearances, goals, assists; the PlayerCard is refreshed", async () => {
    await flag("match.realtimeProfiles", true);
    const [a, b] = w.u10.athletes;
    const out = await onMatchEvents(msg("goal", a!));
    expect(out.skipped).toBe(false);
    expect(out.refreshed).toEqual(expect.arrayContaining([a, b]));
    // Not confirmed yet: no milestones.
    expect(out.milestones).toEqual([]);
    const extras = await development.playerCardExtras({ athleteId: a! }, { authData: w.coach });
    expect(extras.season).toMatchObject({ appearances: 1, goals: 1, assists: 0 });
    const eb = await development.playerCardExtras({ athleteId: b! }, { authData: w.coach });
    expect(eb.season).toMatchObject({ appearances: 1, goals: 0, assists: 1 });
    // A redelivery doesn't double count.
    await onMatchEvents(msg("goal", a!));
    const again = await development.playerCardExtras({ athleteId: a! }, { authData: w.coach });
    expect(again.season).toMatchObject({ appearances: 1, goals: 1 });
  });

  it("a milestone is awarded once at the confirmed full time, with a celebration", async () => {
    const [a] = w.u10.athletes;
    await sync([tap({ kind: "full_time", minute: 60, period: 1 })]);
    await competition.confirmFullTime(
      { idempotencyKey: idem(), fixtureId, version },
      { authData: w.coach },
    );
    // confirmFullTime publishes full_time_confirmed itself, and the subscriber of this service (delivered in tests)
    // runs it too: whichever of the two runs first awards the milestone, the other finds it awarded. So this call
    // may return the award or nothing (train 9, item 36: the subscriber had already won the race). What must hold
    // either way is that the milestone exists exactly once and a repeat delivery awards nothing.
    const first = await onMatchEvents(msg("full_time_confirmed"));
    expect(first.milestones.length).toBeLessThanOrEqual(1);
    for (const m of first.milestones)
      expect(m).toEqual(expect.objectContaining({ athleteId: a, kind: "first_goal" }));
    const second = await onMatchEvents(msg("full_time_confirmed"));
    expect(second.milestones).toEqual([]);
    const extras = await development.playerCardExtras({ athleteId: a! }, { authData: w.coach });
    expect(extras.season?.milestones.map((m) => m.kind)).toEqual(["first_goal"]);
    // Clean sheet only when the other side didn't score: they didn't.
    expect(extras.season?.cleanSheets).toBe(1);
  });
});
