import { newPublicId, withTenant } from "@academorix/db";
import { describe, expect, it } from "vitest";

import { AthleteRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import { upsertAthlete } from "../actions/internal.action";
import { onAthleteUpdated } from "../listeners/wiring.listener";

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
    const [t1, t2, t3] = [1, 2, 3];
    const read = async () =>
      withTenant(await getOrm(), { tenantID: tenantId }, (em) =>
        em.findOneOrFail(AthleteRow, { id: athleteId as never }),
      );
    await onAthleteUpdated({ ...base, sourceSeq: t1 });
    // In order: a newer snapshot applies.
    await onAthleteUpdated({
      ...base,
      status: "archived",
      photoConsent: false,
      sourceSeq: t2,
    });
    expect(await read()).toMatchObject({ status: "archived" });
    // The older one (and an equal one, a redelivery) arrive late: ignored.
    await onAthleteUpdated({ ...base, status: "active", photoConsent: true, sourceSeq: t1 });
    await onAthleteUpdated({ ...base, status: "active", sourceSeq: t2 });
    expect(await read()).toMatchObject({ status: "archived" });
    await onAthleteUpdated({ ...base, status: "active", sourceSeq: t3 });
    expect(await read()).toMatchObject({ status: "active", sourceSeq: 3 });
    // An unversioned write (the sync endpoint's / athlete-registered's path) no longer changes it.
    await withTenant(await getOrm(), { tenantID: tenantId }, async (em) => {
      await upsertAthlete(em, tenantId, {
        athleteId,
        scopePath: "acad.team_a",
        firstName: "Old",
        lastName: "Name",
        dateOfBirth: "2011-02-09",
        status: "archived",
      });
      await em.flush();
    });
    expect(await read()).toMatchObject({ firstName: "Noor", status: "active", sourceSeq: 3 });
  });

  it("stores the seq when the athlete is first created by a snapshot", async () => {
    const tenantId = newPublicId("tenant");
    const athleteId = newPublicId("athlete");
    await onAthleteUpdated({
      version: 1,
      dedupeKey: "c",
      tenantId,
      athleteId,
      scopePath: "acad.team_a",
      firstName: "New",
      lastName: "Kid",
      dateOfBirth: "2012-01-01",
      gender: "male",
      photoConsent: false,
      selfUserId: null,
      status: "active",
      sourceSeq: 9,
      occurredAt: new Date().toISOString(),
    });
    const row = await withTenant(await getOrm(), { tenantID: tenantId }, (em) =>
      em.findOneOrFail(AthleteRow, { id: athleteId as never }),
    );
    expect(row.sourceSeq).toBe(9);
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
