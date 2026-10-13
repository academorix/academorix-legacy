import { newPublicId, withTenant } from "@academorix/db";
import { describe, expect, it } from "vitest";

import { AthleteRow } from "./entities";
import { getOrm } from "./orm";
import { onAthleteUpdated } from "./wiring";

/*
 * people.athlete-updated → safety learns the athlete's own login (`selfUserId`), which messaging's
 * contacts need to let a coach message a 13+ athlete (a guardian copied in). Redelivery-safe.
 */

describe("safety ← people.athlete-updated", () => {
  it("records the athlete's own login and follows later changes", async () => {
    const tenantId = newPublicId("tenant");
    const athleteId = newPublicId("athlete");
    const userId = newPublicId("user");
    const msg = {
      version: 1 as const,
      dedupeKey: `athlete:${athleteId}:1`,
      tenantId,
      athleteId,
      scopePath: "acad.team_a",
      firstName: "Zain",
      lastName: "Rahman",
      dateOfBirth: "2011-02-09",
      gender: "male",
      photoConsent: true,
      selfUserId: userId,
      status: "active",
      occurredAt: new Date().toISOString(),
    };
    await onAthleteUpdated(msg);
    await onAthleteUpdated(msg); // redelivery
    const rows = await withTenant(await getOrm(), { tenantID: tenantId }, (em) =>
      em.find(AthleteRow, {}),
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ firstName: "Zain", athleteUserId: userId });

    await onAthleteUpdated({ ...msg, selfUserId: null, status: "archived" });
    const after = await withTenant(await getOrm(), { tenantID: tenantId }, (em) =>
      em.findOneOrFail(AthleteRow, { id: athleteId as never }),
    );
    expect(after).toMatchObject({ athleteUserId: null, status: "archived" });
  });
});
