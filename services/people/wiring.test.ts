import { newPublicId, withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { people } from "~encore/clients";

import { EnrollmentRow, OfferRow, TrialSessionRow } from "./entities";
import { getOrm } from "./orm";
import { PUBLIC_LIMITS, publicRequestCounter, ipHash } from "./rate-limit";
import {
  onCardUpdated,
  onMedicalStatus,
  onRegistrationInvoiced,
  onTrialSessionChanged,
} from "./subscriptions";
import { buildTestWorld, draft, type TestWorld } from "./testing";

/*
 * people ← commerce (first invoice / pay link), scheduling (trial sessions), development (card
 * mirror) and medical (clearance → eligibility); public registration rate limits.
 * Handlers are called directly: `encore test` doesn't deliver Pub/Sub.
 */

let W: TestWorld;
beforeAll(async () => {
  W = await buildTestWorld("pwire");
});

const inTenant = async <T>(fn: Parameters<typeof withTenant<T>>[2]) =>
  withTenant(await getOrm(), { tenantID: W.tenantId }, fn);

describe("people ← commerce.invoice-issued-for-registration", () => {
  it("an offer gets its first invoice + pay link (redelivery-safe)", async () => {
    const offerId = newPublicId("offer");
    const guardianUserId = newPublicId("user");
    await inTenant(async (em) => {
      em.create(OfferRow, {
        id: offerId as never,
        tenantId: W.tenantId as never,
        scopeId: W.teams.u10.scopeId as never,
        scopePath: W.teams.u10.scopePath,
        teamId: W.teams.u10.id as never,
        waitlistEntryId: null,
        registrationId: null,
        athleteId: null,
        child: { firstName: "Hamad", lastName: "K", dateOfBirth: "2016-01-01" },
        guardianUserId: guardianUserId as never,
        guardianName: "Mona K",
        origin: "manual",
        planId: null,
        status: "accepted",
        sentAt: new Date(),
        expiresAt: new Date(Date.now() + 86_400_000),
        decidedAt: new Date(),
        decidedByUserId: null,
        reason: null,
        invoiceId: null,
        enrollmentId: null,
        payLink: null,
      });
      await em.flush();
    });
    const invoiceId = newPublicId("invoice");
    const msg = {
      version: 1 as const,
      dedupeKey: `registration-invoice:${offerId}`,
      tenantId: W.tenantId,
      athleteId: newPublicId("athlete"),
      source: "offer" as const,
      sourceId: offerId,
      membershipId: newPublicId("membership"),
      invoiceId,
      number: "INV-0042",
      status: "issued",
      amountDue: { amountMinor: 42_000, currency: "AED" },
      dueOn: "2026-10-06",
      payPath: `/pay/${invoiceId}`,
      occurredAt: new Date().toISOString(),
    };
    await onRegistrationInvoiced(msg);
    await onRegistrationInvoiced(msg);
    const list = await people.listOffers({}, { authData: W.owner });
    const o = list.offers.find((x) => x.id === offerId);
    expect(o?.invoiceId).toBe(invoiceId);
    expect(o?.payLink).toEqual({
      invoiceId,
      number: "INV-0042",
      amountDue: { amountMinor: 42_000, currency: "AED" },
      status: "issued",
      path: `/pay/${invoiceId}`,
    });
  });
});

describe("people ← scheduling / development / medical", () => {
  it("a trial session lands in the CRM read model and follows a cancel", async () => {
    const id = newPublicId("event");
    const session = {
      id,
      scopeId: W.teams.u10.scopeId,
      scopePath: W.teams.u10.scopePath,
      teamId: W.teams.u10.id,
      title: "Open trial",
      sportKey: "football",
      branchName: "Downtown",
      venue: "Pitch 1",
      startsAt: new Date(Date.now() + 3 * 86_400_000).toISOString(),
      endsAt: new Date(Date.now() + 3 * 86_400_000 + 3_600_000).toISOString(),
      capacity: 12,
      status: "scheduled",
    };
    const base = {
      version: 1 as const,
      tenantId: W.tenantId,
      occurredAt: new Date().toISOString(),
    };
    await onTrialSessionChanged({ ...base, dedupeKey: "t1", session });
    await onTrialSessionChanged({
      ...base,
      dedupeKey: "t2",
      session: { ...session, status: "cancelled" },
    });
    const row = await inTenant((em) =>
      em.findOne(TrialSessionRow, { id: id as never }, { filters: { scope: false } }),
    );
    expect(row).toMatchObject({ title: "Open trial", capacity: 12, status: "cancelled" });
  });

  it("card-updated mirrors the whole card onto the placement; medical clearance feeds eligibility", async () => {
    const created = await people.createAthlete(draft(W.teams.u10.id), { authData: W.owner });
    const athleteId = created.athlete.id;
    const enrollmentId = await inTenant(
      async (em) =>
        (
          await em.findOneOrFail(
            EnrollmentRow,
            { athleteId: athleteId as never },
            { filters: { scope: false } },
          )
        ).id,
    );
    await onCardUpdated({
      version: 1,
      dedupeKey: "card-1",
      tenantId: W.tenantId,
      enrollmentId,
      athleteId,
      teamId: W.teams.u10.id,
      sportKey: "football",
      seasonId: W.seasonId,
      values: { pace: 71, shooting: 64 },
      changed: ["pace"],
      evolvedTo: null,
      assessmentId: "asm_x",
      occurredAt: new Date().toISOString(),
    });
    const e = await inTenant((em) =>
      em.findOne(EnrollmentRow, { id: enrollmentId as never }, { filters: { scope: false } }),
    );
    expect(e?.attributes).toEqual({ pace: 71, shooting: 64 });

    const before = (await people.getAthlete({ id: athleteId }, { authData: W.owner })).eligibility;
    expect(before.medicalClearance).toBe("unknown");
    await onMedicalStatus({
      version: 1,
      dedupeKey: "m1",
      tenantId: W.tenantId,
      athleteId,
      status: "available",
      statusNote: null,
      clearance: "expired",
      clearanceExpiresOn: "2026-01-01",
      hasAlert: false,
      cause: "clearance",
      occurredAt: new Date().toISOString(),
    });
    const after = (await people.getAthlete({ id: athleteId }, { authData: W.owner })).eligibility;
    expect(after.medicalClearance).toBe("expired");
  });
});

describe("public registration link rate limit", () => {
  it("refuses a network over the limit with resource_exhausted", async () => {
    // Pre-fill this window's counter for the test client ("unknown" IP in encore test).
    const window = String(Math.floor(Date.now() / PUBLIC_LIMITS.options.windowMs));
    await publicRequestCounter.set(
      { tenant: W.tenantId, op: "options", ip: ipHash(W.tenantId, "unknown"), window },
      PUBLIC_LIMITS.options.max,
    );
    await expect(people.publicRegistrationOptions({ tenantId: W.tenantId })).rejects.toMatchObject({
      code: "resource_exhausted",
    });
  });
});
