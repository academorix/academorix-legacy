import { newPublicId, withTenant } from "@academorix/db";
import { describe, expect, it } from "vitest";
import { player_development as development } from "~encore/clients";

import { DevAthleteRow, DevEnrollmentRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import { onAthleteRegistered, onAthleteUpdated } from "../listeners/subscriptions.listener";
import { devWorld } from "../../../__tests__/test-world";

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

  it("ignores an older photoConsent: true that arrives after a newer withdrawal; in-order updates apply", async () => {
    const tenantId = newPublicId("tenant");
    const athleteId = newPublicId("athlete");
    const base = {
      version: 1 as const,
      dedupeKey: "o",
      tenantId,
      athleteId,
      scopePath: "root",
      firstName: "Dana",
      lastName: "S",
      dateOfBirth: "2014-02-02",
      gender: "female",
      photoConsent: true,
      selfUserId: null,
      status: "active",
      occurredAt: new Date().toISOString(),
    };
    const [t1, t2, t3] = [1, 2, 3];
    const read = async () =>
      withTenant(await getOrm(), { tenantID: tenantId }, (em) =>
        em.findOneOrFail(DevAthleteRow, { id: athleteId as never }),
      );
    await onAthleteUpdated({ ...base, sourceSeq: t1 });
    expect(await read()).toMatchObject({ photoConsent: true });
    // The guardian withdraws (newer), then the older snapshot arrives late.
    await onAthleteUpdated({ ...base, photoConsent: false, sourceSeq: t2 });
    await onAthleteUpdated({ ...base, photoConsent: true, sourceSeq: t1 });
    expect(await read()).toMatchObject({ photoConsent: false });
    // A redelivery of the same version does not flip it either.
    await onAthleteUpdated({ ...base, photoConsent: true, sourceSeq: t2 });
    expect(await read()).toMatchObject({ photoConsent: false });
    // A newer grant applies.
    await onAthleteUpdated({ ...base, photoConsent: true, sourceSeq: t3 });
    expect(await read()).toMatchObject({ photoConsent: true });
  });

  it("fails closed: an equal seq that withdraws consent still applies the withdrawal", async () => {
    const tenantId = newPublicId("tenant");
    const athleteId = newPublicId("athlete");
    const base = {
      version: 1 as const,
      dedupeKey: "e",
      tenantId,
      athleteId,
      scopePath: "root",
      firstName: "Eli",
      lastName: "S",
      dateOfBirth: "2014-02-02",
      gender: "male",
      photoConsent: true,
      selfUserId: null,
      status: "active",
      occurredAt: new Date().toISOString(),
    };
    const read = async () =>
      withTenant(await getOrm(), { tenantID: tenantId }, (em) =>
        em.findOneOrFail(DevAthleteRow, { id: athleteId as never }),
      );
    await onAthleteUpdated({ ...base, sourceSeq: 4 });
    await onAthleteUpdated({ ...base, photoConsent: false, sourceSeq: 4 });
    expect(await read()).toMatchObject({ photoConsent: false, sourceSeq: 4 });
    // ...but an equal seq never grants.
    await onAthleteUpdated({ ...base, photoConsent: true, sourceSeq: 4 });
    expect(await read()).toMatchObject({ photoConsent: false });
  });

  it("M2: a legacy row holding a newer withdrawal (clock) isn't undone by a late versioned older grant", async () => {
    const tenantId = newPublicId("tenant");
    const athleteId = newPublicId("athlete");
    const base = {
      version: 1 as const,
      dedupeKey: "m2",
      tenantId,
      athleteId,
      scopePath: "root",
      firstName: "Mira",
      lastName: "S",
      dateOfBirth: "2014-02-02",
      gender: "female",
      photoConsent: true,
      selfUserId: null,
      status: "active",
      occurredAt: new Date(Date.now() - 3_600_000).toISOString(),
    };
    const read = async () =>
      withTenant(await getOrm(), { tenantID: tenantId }, (em) =>
        em.findOneOrFail(DevAthleteRow, { id: athleteId as never }),
      );
    await onAthleteUpdated(base); // unversioned grant
    // An old instance applied a newer withdrawal without a seq (clock only).
    await onAthleteUpdated({ ...base, photoConsent: false, occurredAt: new Date().toISOString() });
    expect(await read()).toMatchObject({ photoConsent: false, sourceSeq: null });
    // A versioned grant that is older by the clock arrives late: it stays withdrawn.
    await onAthleteUpdated({ ...base, sourceSeq: 3 });
    expect(await read()).toMatchObject({ photoConsent: false, sourceSeq: null });
    // A newer-by-clock versioned grant applies.
    await onAthleteUpdated({
      ...base,
      sourceSeq: 4,
      occurredAt: new Date(Date.now() + 1000).toISOString(),
    });
    expect(await read()).toMatchObject({ photoConsent: true, sourceSeq: 4 });
  });

  it("H3: a versioned withdrawal isn't vetoed by a later-stamped unversioned grant on a NULL-seq row", async () => {
    const tenantId = newPublicId("tenant");
    const athleteId = newPublicId("athlete");
    const base = {
      version: 1 as const,
      dedupeKey: "h3",
      tenantId,
      athleteId,
      scopePath: "root",
      firstName: "Hana",
      lastName: "S",
      dateOfBirth: "2014-02-02",
      gender: "female",
      photoConsent: true,
      selfUserId: null,
      status: "active",
      occurredAt: new Date(Date.now() + 3_600_000).toISOString(), // stamped in the future
    };
    const read = async () =>
      withTenant(await getOrm(), { tenantID: tenantId }, (em) =>
        em.findOneOrFail(DevAthleteRow, { id: athleteId as never }),
      );
    await onAthleteUpdated(base); // unversioned: sourceSeq stays NULL, facts_at is the future
    expect(await read()).toMatchObject({ photoConsent: true, sourceSeq: null });
    await onAthleteUpdated({
      ...base,
      photoConsent: false,
      sourceSeq: 3,
      occurredAt: new Date().toISOString(),
    });
    expect(await read()).toMatchObject({ photoConsent: false, sourceSeq: 3 });
  });

  it("ignores an unversioned event once a versioned snapshot was applied", async () => {
    const tenantId = newPublicId("tenant");
    const athleteId = newPublicId("athlete");
    const base = {
      version: 1 as const,
      dedupeKey: "u",
      tenantId,
      athleteId,
      scopePath: "root",
      firstName: "Uma",
      lastName: "S",
      dateOfBirth: "2014-02-02",
      gender: "female",
      photoConsent: false,
      selfUserId: null,
      status: "active",
      occurredAt: new Date().toISOString(),
    };
    const read = async () =>
      withTenant(await getOrm(), { tenantID: tenantId }, (em) =>
        em.findOneOrFail(DevAthleteRow, { id: athleteId as never }),
      );
    await onAthleteUpdated({ ...base, sourceSeq: 7 });
    // A later wall clock, but no seq: an older fact by definition.
    await onAthleteUpdated({
      ...base,
      firstName: "Old",
      photoConsent: true,
      occurredAt: new Date(Date.now() + 60_000).toISOString(),
    });
    expect(await read()).toMatchObject({ firstName: "Uma", photoConsent: false, sourceSeq: 7 });
  });

  it("keeps the athlete's own login when the older creation event (no login) arrives last", async () => {
    const tenantId = newPublicId("tenant");
    const athleteId = newPublicId("athlete");
    const selfUserId = newPublicId("user");
    const created = {
      version: 1 as const,
      dedupeKey: "c1",
      tenantId,
      athleteId,
      scopePath: "root",
      firstName: "Maya",
      lastName: "K",
      dateOfBirth: "2007-05-05",
      gender: "female",
      photoConsent: false,
      selfUserId: null,
      status: "active",
      occurredAt: new Date(Date.now() - 1_000).toISOString(),
    };
    // people publishes the creation, then the link-login; Pub/Sub delivers them in either order.
    await onAthleteUpdated({
      ...created,
      dedupeKey: "l1",
      selfUserId,
      occurredAt: new Date().toISOString(),
    });
    await onAthleteUpdated(created);
    const row = await withTenant(await getOrm(), { tenantID: tenantId }, (em) =>
      em.findOne(DevAthleteRow, { id: athleteId as never }),
    );
    expect(row).toMatchObject({ selfUserId, firstName: "Maya" });
  });
});

describe("development ← people.athlete-registered", () => {
  // api-e2e (ACA-358): the event's scopePath is the athlete's branch; written onto the
  // enrollment it hid the athlete from its team's coach ("athlete not found").
  it("places the enrollment on its team's path, so the team's coach sees the athlete", async () => {
    const w = await devWorld("registered");
    const athleteId = newPublicId("athlete");
    const enrollmentId = newPublicId("enrollment");
    await onAthleteRegistered({
      version: 1,
      dedupeKey: "r1",
      tenantId: w.tenantId,
      scopeId: newPublicId("scope"),
      scopePath: w.branchPath,
      athleteId,
      athlete: { firstName: "New", lastName: "Kid", dateOfBirth: "2017-04-01" },
      guardians: [],
      enrollment: {
        enrollmentId,
        teamId: w.u10.id,
        seasonId: newPublicId("season"),
        sportKey: "football",
        startedOn: "2026-09-01",
      },
      membership: null,
      source: "create",
      sourceId: null,
      actorUserId: null,
      occurredAt: new Date().toISOString(),
    });
    const row = await withTenant(await getOrm(), { tenantID: w.tenantId }, (em) =>
      em.findOne(DevEnrollmentRow, { id: enrollmentId as never }, { filters: { scope: false } }),
    );
    expect(row?.scopePath).toBe(w.u10.path);
    await expect(
      development.goalOptions({ athleteId }, { authData: w.coach }),
    ).resolves.toBeDefined();
  });
});
