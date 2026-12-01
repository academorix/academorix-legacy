import { newPublicId } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { people } from "~encore/clients";

import type { SeasonRefV1 } from "../../../../../../../platform/identity/tenancy/src/infra/topics";
import { applySeasonRollover, RolloverTargetPending } from "../services/rollover.service";
import { onSeasonChanged } from "../listeners/structure.listener";
import { buildTestWorld, draft, type TestWorld } from "../../../__tests__/testing";

/*
 * Season rollover step 2 (row 2.54): `season-changed` kind `rolled_over` opens a placement on
 * the mapped team for each eligible athlete, reports the ineligible, never places twice, and
 * stays inside the message's tenant.
 */

let W: TestWorld;
let other: TestWorld;
let next: SeasonRefV1;
let u11: { id: string };
let eligibleId: string;
let tooOldId: string;

beforeAll(async () => {
  W = await buildTestWorld("rol");
  other = await buildTestWorld("rolx");
  next = {
    id: newPublicId("season"),
    name: "2027/28",
    status: "upcoming",
    startsOn: "2027-09-01",
    endsOn: "2028-06-30",
  };
  u11 = await W.addTeam({
    name: "U11 Boys",
    ageGroup: "U11",
    seasonId: next.id,
    seasonName: next.name,
    seasonStatus: "upcoming",
    ageRule: { cutoff: "2027-09-01", minAge: 9, maxAge: 10 },
  });
  // Born 2017: 10 on the 2027 cut-off → eligible for U11.
  eligibleId = (await people.createAthlete(draft(W.teams.u10.id) as never, { authData: W.owner }))
    .athlete.id;
  // Born 2015 on the swim squad (no age rule): 12 on the cut-off → too old for U11.
  const old = draft(W.teams.swim.id);
  old.athlete.dateOfBirth = "2015-03-02";
  tooOldId = (await people.createAthlete(old as never, { authData: W.owner })).athlete.id;
});

const rollover = () => ({
  fromSeasonId: W.seasonId,
  toSeasonId: next.id,
  teamMap: [
    { fromTeamId: W.teams.u10.id, toTeamId: u11.id },
    { fromTeamId: W.teams.swim.id, toTeamId: u11.id },
  ],
});

describe("season rollover — athletes", () => {
  it("places eligible athletes on the mapped team and reports the ineligible", async () => {
    const r = await applySeasonRollover(W.tenantId, next, rollover());
    expect(r.placed).toBe(1);
    expect(r.ineligible.map((x) => x.athleteId)).toEqual([tooOldId]);
    expect(r.blocked).toEqual([]);
    const board = await people.adminRosters({ seasonId: next.id }, { authData: W.owner });
    const team = board.teams.find((t) => t.teamId === u11.id)!;
    expect(team.players.map((p) => p.athleteId)).toEqual([eligibleId]);
  });

  it("is idempotent: a redelivery places nobody twice", async () => {
    const r = await applySeasonRollover(W.tenantId, next, rollover());
    expect(r.placed).toBe(0);
    expect(r.alreadyPlaced).toBe(1);
  });

  it("the subscriber runs it for `rolled_over` only", async () => {
    await onSeasonChanged({
      version: 1,
      dedupeKey: newPublicId("event"),
      tenantId: W.tenantId,
      season: next,
      teamIds: [u11.id],
      occurredAt: new Date().toISOString(),
    });
    const r = await applySeasonRollover(W.tenantId, next, rollover());
    expect(r.alreadyPlaced).toBe(1);
  });

  it("waits (retries) while a target team hasn't synced", async () => {
    await expect(
      applySeasonRollover(W.tenantId, next, {
        ...rollover(),
        teamMap: [{ fromTeamId: W.teams.u10.id, toTeamId: newPublicId("team") }],
      }),
    ).rejects.toBeInstanceOf(RolloverTargetPending);
  });

  it("isolation: another tenant's message can't see or place this tenant's teams", async () => {
    await expect(applySeasonRollover(other.tenantId, next, rollover())).rejects.toBeInstanceOf(
      RolloverTargetPending,
    );
  });
});
