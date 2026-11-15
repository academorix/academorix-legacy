import { newPublicId, withTenant } from "@academorix/db";
import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { people } from "~encore/clients";

import { LeadRow, TrialBookingRow } from "../entities";
import { applyTrialSession } from "../internal";
import { getOrm } from "../orm";
import { buildTestWorld, type TestWorld } from "../testing";
import { autoBookable, splitName } from "./website-lead";

/*
 * A confirmed website form becomes a lead (plan sites-builder Stage 4 §9.12, open decision B): a
 * request takes no place; an automatic booking only while more places are free than the academy
 * keeps and more than 12 hours ahead; idempotent on marketing's request id; tenant from the caller
 * (marketing resolved it from the host), never visible to another academy.
 */

let A: TestWorld;
let B: TestWorld;

const session = async (w: TestWorld, capacity: number, hours: number) => {
  const id = newPublicId("event");
  await applyTrialSession(w.tenantId, {
    id,
    scopeId: w.teams.u10.scopeId,
    scopePath: w.teams.u10.scopePath,
    teamId: w.teams.u10.id,
    title: "Open trial",
    sportKey: "football",
    branchName: "Downtown",
    venue: "Pitch 1",
    startsAt: new Date(Date.now() + hours * 3_600_000).toISOString(),
    endsAt: new Date(Date.now() + (hours + 1) * 3_600_000).toISOString(),
    capacity,
    status: "scheduled",
  });
  return id;
};

const request = (
  w: TestWorld,
  over: Partial<Parameters<typeof people.createWebsiteLead>[0]> = {},
) =>
  people.createWebsiteLead({
    tenantId: w.tenantId,
    requestId: randomUUID(),
    kind: "trial",
    contact: { name: "Fatima Al Zaabi", email: "fatima.alzaabi@family.example", phone: null },
    childFirstName: null,
    ageBand: "8-11",
    message: null,
    sportKey: "football",
    branchScopeId: null,
    trialEventId: null,
    teamId: null,
    mode: "staff",
    keptPlaces: 1,
    forWhom: null,
    answers: [],
    reference: "TR-0001",
    ...over,
  });

const bookingsOn = async (w: TestWorld, eventId: string) =>
  withTenant(await getOrm(), { tenantID: w.tenantId }, (em) =>
    em.count(TrialBookingRow, { eventId: eventId as never, status: { $ne: "cancelled" } }),
  );

beforeAll(async () => {
  A = await buildTestWorld("wla");
  B = await buildTestWorld("wlb");
});

describe("website leads: pure rules", () => {
  it("splits a typed name", () => {
    expect(splitName("  Fatima   Al Zaabi ")).toEqual({
      firstName: "Fatima",
      lastName: "Al Zaabi",
    });
    expect(splitName("Omar")).toEqual({ firstName: "Omar", lastName: "" });
  });

  it("books automatically only with spare places beyond the kept ones, 12 hours ahead", () => {
    const now = new Date();
    const s = {
      status: "scheduled",
      startsAt: new Date(now.getTime() + 48 * 3_600_000),
      capacity: 10,
    };
    expect(autoBookable(s, 8, 1, now)).toBe(true);
    expect(autoBookable(s, 9, 1, now)).toBe(false);
    expect(
      autoBookable({ ...s, startsAt: new Date(now.getTime() + 6 * 3_600_000) }, 0, 1, now),
    ).toBe(false);
    expect(autoBookable({ ...s, status: "cancelled" }, 0, 0, now)).toBe(false);
  });
});

describe("website leads: the hand-off", () => {
  it("a request is a website lead with no consent and takes no place; idempotent", async () => {
    const eventId = await session(A, 10, 48);
    const requestId = randomUUID();
    const one = await request(A, { requestId, trialEventId: eventId });
    const two = await request(A, { requestId, trialEventId: eventId });
    expect(one.outcome).toBe("requested");
    expect(two.leadId).toBe(one.leadId);
    expect(await bookingsOn(A, eventId)).toBe(0);
    const lead = await withTenant(await getOrm(), { tenantID: A.tenantId }, (em) =>
      em.findOne(LeadRow, { id: one.leadId as never }, { filters: { scope: false } }),
    );
    expect(lead).toMatchObject({ source: "website", stage: "new" });
    expect(lead?.consent).toMatchObject({ marketing: false, via: "web_form" });
  });

  it("automatic: booked while places are open, a request (waits) once only kept places are left", async () => {
    const eventId = await session(A, 2, 48);
    const first = await request(A, { trialEventId: eventId, mode: "auto", keptPlaces: 1 });
    expect(first.outcome).toBe("booked");
    expect(first.trialBookingId).toMatch(/^tbk_/);
    const second = await request(A, { trialEventId: eventId, mode: "auto", keptPlaces: 1 });
    expect(second.outcome).toBe("waits");
    expect(await bookingsOn(A, eventId)).toBe(1);
  });

  it("another academy never sees the lead (tenant isolation)", async () => {
    const r = await request(A);
    const inB = await withTenant(await getOrm(), { tenantID: B.tenantId }, (em) =>
      em.findOne(LeadRow, { id: r.leadId as never }, { filters: { scope: false } }),
    );
    expect(inB).toBeNull();
  });

  it("refuses a form without a name or a contact", async () => {
    await expect(
      request(A, { contact: { name: " ", email: null, phone: null } }),
    ).rejects.toMatchObject({
      code: "invalid_argument",
    });
  });
});
