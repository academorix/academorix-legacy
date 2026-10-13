import { newPublicId, withTenant } from "@academorix/db";
import { describe, expect, it } from "vitest";

import { DevAthleteRow } from "./entities";
import { getOrm } from "./orm";
import { onAthleteUpdated } from "./subscriptions";

describe("development ← people.athlete-updated", () => {
  it("keeps gender, photo consent and the athlete's own login (awards' sharing rule reads them)", async () => {
    const tenantId = newPublicId("tenant");
    const athleteId = newPublicId("athlete");
    const selfUserId = newPublicId("user");
    const msg = {
      version: 1 as const,
      dedupeKey: "u1",
      tenantId,
      athleteId,
      scopePath: "root",
      firstName: "Layla",
      lastName: "H",
      dateOfBirth: "2014-02-02",
      gender: "female",
      photoConsent: false,
      selfUserId: null,
      status: "active",
      occurredAt: new Date().toISOString(),
    };
    await onAthleteUpdated(msg);
    await onAthleteUpdated({ ...msg, dedupeKey: "u2", photoConsent: true, selfUserId });
    const row = await withTenant(await getOrm(), { tenantID: tenantId }, (em) =>
      em.findOne(DevAthleteRow, { id: athleteId as never }),
    );
    expect(row).toMatchObject({
      gender: "female",
      photoConsent: true,
      selfUserId,
      firstName: "Layla",
    });
  });
});
