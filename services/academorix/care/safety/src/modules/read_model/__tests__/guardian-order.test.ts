import { newPublicId, withTenant } from "@academorix/db";
import { describe, expect, it } from "vitest";

import { GuardianRow } from "../../../database/entities/entities";
import { onAthleteRegistered, onGuardianLinked } from "../actions/internal.action";
import { getOrm } from "../../../database/orm";

/*
 * Pub/Sub is at-least-once and unordered. Spec 052: athlete-registered omits a guardian until they
 * claim their invite, and guardian-linked "linked" arrives at the claim. A late or redelivered
 * athlete-registered must not unlink the claimed guardian.
 */

describe("safety ← people event ordering", () => {
  it("a stale athlete-registered does not unlink a guardian who already claimed", async () => {
    const tenantId = newPublicId("tenant");
    const athleteId = newPublicId("athlete");
    const staff = newPublicId("user");
    const claimed = newPublicId("user");
    const registered = {
      version: 1 as const,
      dedupeKey: `athlete:${athleteId}:1`,
      tenantId,
      scopeId: newPublicId("scope"),
      scopePath: "acad.team_a",
      athleteId,
      athlete: { firstName: "Mona", lastName: "Nasser", dateOfBirth: "2017-03-02" },
      guardians: [{ userId: staff, isPrimary: true }],
      enrollment: null,
      membership: null,
      source: "create" as const,
      sourceId: null,
      occurredAt: new Date().toISOString(),
    };
    const linkedUserIds = async () =>
      (
        await withTenant(await getOrm(), { tenantID: tenantId }, (em) =>
          em.find(GuardianRow, { athleteId: athleteId as never }),
        )
      )
        .map((g) => g.userId as string)
        .sort();

    await onAthleteRegistered(registered as never);
    await onGuardianLinked({
      version: 1,
      dedupeKey: `guardian:${athleteId}:${claimed}`,
      tenantId,
      athleteId,
      userId: claimed,
      kind: "linked",
      childCount: 1,
      occurredAt: new Date().toISOString(),
    } as never);
    await onAthleteRegistered(registered as never); // late / redelivered, without `claimed`

    expect(await linkedUserIds()).toEqual([staff, claimed].sort());

    await onGuardianLinked({
      version: 1,
      dedupeKey: `guardian:${athleteId}:${claimed}:u`,
      tenantId,
      athleteId,
      userId: claimed,
      kind: "unlinked",
      childCount: 0,
      occurredAt: new Date().toISOString(),
    } as never);
    expect(await linkedUserIds()).toEqual([staff]); // unlinking still works, via guardian-linked
  });
});
