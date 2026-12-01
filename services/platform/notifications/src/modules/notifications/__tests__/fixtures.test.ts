import { fromPublicId, newPublicId, toPublicId } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { notifications, scheduling } from "~encore/clients";

import type { FixtureChangedV1 } from "../../../../../../competitions/competition/src/infra/topics";
import {
  buildTestWorld,
  type TestWorld,
} from "../../../../../../academorix/people/src/__tests__/testing";
import { authAs } from "#lib/testing";
import { onFixtures } from "../listeners/subscriptions.listener";

/*
 * Row 2.44: competition.fixture-changed → one inbox item per guardian / adult athlete / coach of
 * the fixture's team on `result` and `moved`, deduped per fixture version, no child name, deep
 * link to the fixture. Other kinds stay silent (scheduling's match session covers them).
 */

let P: TestWorld;
let Q: TestWorld;
let teamId: string;
const staffId = newPublicId("staff");
const athleteId = newPublicId("athlete");
const guardian = newPublicId("user");
const adultAthlete = newPublicId("user");
const coach = newPublicId("user");
const outsider = newPublicId("user");

const inbox = async (userId: string) =>
  (
    await notifications.notifications(
      { category: "schedule" },
      { authData: authAs({ tenantID: P.tenantId, userID: userId, name: "Member" }) },
    )
  ).items.filter((n) => n.kind.startsWith("fixture_"));

function msg(over: Partial<FixtureChangedV1> & Pick<FixtureChangedV1, "kind">): FixtureChangedV1 {
  const fixtureId = over.fixtureId ?? newPublicId("event");
  return {
    version: 1,
    dedupeKey: `${over.kind}:${fixtureId}:1`,
    tenantId: P.tenantId,
    fixtureId,
    competitionId: newPublicId("event"),
    competitionName: "Junior League U10",
    teamId,
    scopePath: P.teams.u10.scopePath,
    eventId: null,
    title: "vs Rivals FC · Junior League U10",
    opponent: "Rivals FC",
    homeAway: "home",
    startsAt: "2026-11-01T09:00:00.000Z",
    endsAt: "2026-11-01T10:30:00.000Z",
    venue: "Main pitch",
    status: "scheduled",
    result: null,
    occurredAt: new Date().toISOString(),
    ...over,
  };
}

beforeAll(async () => {
  P = await buildTestWorld("ntfx");
  Q = await buildTestWorld("ntfxq");
  teamId = toPublicId("team", fromPublicId("scope", P.teams.u10.scopeId));
  await scheduling.syncTeam(
    { teamId, name: "U10 Boys", sportKey: "football", coachStaffIds: [staffId] },
    { authData: P.owner },
  );
  await scheduling.syncRoster(
    { teamId, members: [{ athleteId, firstName: "Sami", lastName: "Haddad" }] },
    { authData: P.owner },
  );
  for (const [userId, relation, targetId] of [
    [guardian, "guardian", athleteId],
    [adultAthlete, "self", athleteId],
    [coach, "staff", staffId],
    [outsider, "staff", newPublicId("staff")],
  ] as const)
    await scheduling.syncPersonLinks(
      { userId, links: [{ relation, targetId }] },
      { authData: P.owner },
    );
});

describe("notifications ← competition.fixture-changed", () => {
  it("teamAudience lists guardians, the athlete and coaches of the team, nobody else", async () => {
    const r = await scheduling.teamAudience({ teamId }, { authData: P.owner });
    expect(r.teamName).toBe("U10 Boys");
    expect(r.users.map((u) => u.userId).sort()).toEqual([adultAthlete, coach, guardian].sort());
    // The athlete's own login, paired with the athlete (the own-child goal alert names them).
    expect(r.selves).toEqual([{ userId: adultAthlete, athleteId }]);
  });

  it("another academy can't resolve the team (notFound)", async () => {
    await expect(scheduling.teamAudience({ teamId }, { authData: Q.owner })).rejects.toThrow();
  });

  it("a result reaches each member once, with the score and a fixture link, no child name", async () => {
    const m = msg({
      kind: "result",
      status: "completed",
      result: { ours: 3, theirs: 1, outcome: "win" },
    });
    await onFixtures(m);
    await onFixtures(m); // redelivery
    for (const u of [guardian, adultAthlete, coach]) {
      const mine = (await inbox(u)).filter((n) => n.data.fixtureId === m.fixtureId);
      expect(mine).toHaveLength(1);
      expect(mine[0]!.kind).toBe("fixture_result");
      expect(mine[0]!.title).toBe("U10 Boys 3–1 vs Rivals FC");
      expect(mine[0]!.title).not.toContain("Sami");
      expect(mine[0]!.deepLink?.mobile).toBe(`/competition/${m.fixtureId}`);
    }
    expect(await inbox(outsider)).toHaveLength(0);
  });

  it("a move notifies with the new time; scheduled / cancelled stay silent", async () => {
    const fixtureId = newPublicId("event");
    await onFixtures(msg({ kind: "scheduled", fixtureId }));
    await onFixtures(msg({ kind: "cancelled", fixtureId, status: "cancelled" }));
    await onFixtures(
      msg({
        kind: "moved",
        fixtureId,
        dedupeKey: `moved:${fixtureId}:2`,
        startsAt: "2026-11-02T15:00:00.000Z",
      }),
    );
    const mine = (await inbox(guardian)).filter((n) => n.data.fixtureId === fixtureId);
    expect(mine.map((n) => n.kind)).toEqual(["fixture_moved"]);
    // U3: the academy's local time, formatted for the language — never the UTC slice.
    expect(mine[0]!.title).toMatch(/^Fixture moved to Mon 2 Nov, \d{2}:00$/);
    expect(mine[0]!.title).not.toContain("2026-11-02");
  });
});
