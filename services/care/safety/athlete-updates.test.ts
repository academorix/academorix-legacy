import { newPublicId, withTenant } from "@academorix/db";
import { describe, expect, it } from "vitest";

import { AthleteRow } from "./entities";
import { getOrm } from "./orm";
import { onAthleteUpdated } from "./wiring";

/*
 * people.athlete-updated → safety learns the athlete's own login (`selfUserId`), which messaging's
 * contacts need to let a coach message a 13+ athlete (a guardian copied in). Redelivery-safe, and
 * order-safe for the login: people sets a login once and never unlinks it, so an event without
 * one (an older creation event delivered late) keeps the stored login.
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

    // A later event without a login keeps the stored one (people never unlinks a login), while
    // the rest of the record still follows.
    await onAthleteUpdated({ ...msg, selfUserId: null, status: "archived" });
    const after = await withTenant(await getOrm(), { tenantID: tenantId }, (em) =>
      em.findOneOrFail(AthleteRow, { id: athleteId as never }),
    );
    expect(after).toMatchObject({ athleteUserId: userId, status: "archived" });
  });

  it("ignores an older snapshot that arrives after a newer one; in-order updates still apply", async () => {
    const tenantId = newPublicId("tenant");
    const athleteId = newPublicId("athlete");
    const base = {
      version: 1 as const,
      dedupeKey: "o",
      tenantId,
      athleteId,
      scopePath: "acad.team_a",
      firstName: "Noor",
      lastName: "A",
      dateOfBirth: "2011-02-09",
      gender: "female",
      photoConsent: true,
      selfUserId: null,
      status: "active",
      occurredAt: new Date().toISOString(),
    };
    const t1 = "2026-01-01T10:00:00.000Z";
    const t2 = "2026-01-01T10:00:05.000Z";
    const t3 = "2026-01-01T10:00:09.000Z";
    const read = async () =>
      withTenant(await getOrm(), { tenantID: tenantId }, (em) =>
        em.findOneOrFail(AthleteRow, { id: athleteId as never }),
      );
    await onAthleteUpdated({ ...base, sourceUpdatedAt: t1 });
    // In order: a newer snapshot applies.
    await onAthleteUpdated({
      ...base,
      status: "archived",
      photoConsent: false,
      sourceUpdatedAt: t2,
    });
    expect(await read()).toMatchObject({ status: "archived" });
    // The older one (and an equal one, a redelivery) arrive late: ignored.
    await onAthleteUpdated({ ...base, status: "active", photoConsent: true, sourceUpdatedAt: t1 });
    await onAthleteUpdated({ ...base, status: "active", sourceUpdatedAt: t2 });
    expect(await read()).toMatchObject({ status: "archived" });
    await onAthleteUpdated({ ...base, status: "active", sourceUpdatedAt: t3 });
    expect(await read()).toMatchObject({ status: "active" });
  });

  it("out of order: the creation event (no login) after the link-login event keeps the login", async () => {
    const tenantId = newPublicId("tenant");
    const athleteId = newPublicId("athlete");
    const userId = newPublicId("user");
    const base = {
      version: 1 as const,
      tenantId,
      athleteId,
      scopePath: "acad.team_a",
      firstName: "Maya",
      lastName: "Haddad",
      dateOfBirth: "2010-05-01",
      gender: "female",
      photoConsent: false,
      status: "active",
      occurredAt: new Date().toISOString(),
    };
    // The link-login event is delivered first, the older creation event second.
    await onAthleteUpdated({ ...base, dedupeKey: `athlete:${athleteId}:2`, selfUserId: userId });
    await onAthleteUpdated({ ...base, dedupeKey: `athlete:${athleteId}:1`, selfUserId: null });
    const row = await withTenant(await getOrm(), { tenantID: tenantId }, (em) =>
      em.findOneOrFail(AthleteRow, { id: athleteId as never }),
    );
    expect(row.athleteUserId).toBe(userId);
  });
});
