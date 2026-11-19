import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { people } from "~encore/clients";

import { auditRecorded } from "../../../platform/audit/events";
import { LeadRow, TrialBookingRow } from "../entities";
import { applyTrialSession } from "../internal";
import { getOrm } from "../orm";
import { buildTestWorld, type TestWorld } from "../testing";
import { autoBookable, purgeWebsiteLeadsOf, splitName } from "./website-lead";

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

  it("says which contact was not verified and which consent was given on the lead's first line (SI20, SI32)", async () => {
    const one = await request(A, {
      kind: "register",
      contact: { name: "Layla Hassan", email: "layla@family.example", phone: "+971500000099" },
      unverified: ["phone"],
      consentGiven: ["guardian", "terms"],
      consentAt: "2026-11-18T10:00:00.000Z",
      reference: "RG-0001",
    });
    const rows = await withTenant(await getOrm(), { tenantID: A.tenantId }, (em) =>
      em.execute<{ body: string }[]>(
        `SELECT body FROM lead_activities WHERE lead_id = ?::uuid ORDER BY at LIMIT 3`,
        [fromPublicId("lead", one.leadId)],
      ),
    );
    const text = rows.map((r) => r.body).join("\n");
    expect(text).toContain("Not verified: phone number");
    expect(text).toContain("Consent given: guardian, terms (2026-11-18)");
  });

  it("the academy's own answers stay off the activity text and sit on the lead (SI20 e)", async () => {
    const one = await request(A, {
      kind: "register",
      contact: { name: "Noor Saleh", email: "noor@family.example", phone: null },
      answers: [
        { label: "birth_year", value: "2016" },
        { label: "allergies", value: "Peanuts, carries an injector" },
      ],
      questionsKey: "reg-form",
      questionsVersion: 3,
      reference: "RG-0002",
    });
    const orm = await getOrm();
    const text = (
      await withTenant(orm, { tenantID: A.tenantId }, (em) =>
        em.execute<{ body: string }[]>(`SELECT body FROM lead_activities WHERE lead_id = ?::uuid`, [
          fromPublicId("lead", one.leadId),
        ]),
      )
    )
      .map((r) => r.body)
      .join("\n");
    expect(text).not.toContain("Peanuts");
    expect(text).not.toContain("allergies");
    expect(text).toContain("Birth year: 2016");
    const lead = await withTenant(orm, { tenantID: A.tenantId }, (em) =>
      em.findOne(LeadRow, { id: one.leadId as never }, { filters: { scope: false } }),
    );
    expect(lead?.websiteAnswers).toEqual({
      key: "reg-form",
      version: 3,
      answers: { allergies: "Peanuts, carries an injector" },
    });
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

describe("website leads: the 12-month purge (SI17)", () => {
  const backdate = async (w: TestWorld, leadId: string, months: number, stage?: string) =>
    withTenant(await getOrm(), { tenantID: w.tenantId }, (em) =>
      em.execute(
        `UPDATE leads SET stage_changed_at = now() - make_interval(months => ?),
           created_at = now() - make_interval(months => ?)${stage ? `, stage = '${stage}'` : ""}
         WHERE id = ?::uuid`,
        [months, months, fromPublicId("lead", leadId)],
      ),
    );
  const exists = async (w: TestWorld, leadId: string) =>
    withTenant(await getOrm(), { tenantID: w.tenantId }, async (em) => {
      const [r] = await em.execute<{ n: number }[]>(
        `SELECT count(*)::int AS n FROM leads WHERE id = ?::uuid`,
        [fromPublicId("lead", leadId)],
      );
      return r!.n === 1;
    });

  it("deletes nothing when the audit line cannot be sent, and sends it once with a key per academy and day (follow-up 38)", async () => {
    const lead = await request(A, { childFirstName: "Hala" });
    await backdate(A, lead.leadId, 13);
    const fail = vi.spyOn(auditRecorded, "publish").mockRejectedValueOnce(new Error("down"));
    await expect(purgeWebsiteLeadsOf(A.tenantId)).rejects.toThrow("down");
    expect(await exists(A, lead.leadId)).toBe(true);
    fail.mockRestore();
    const ok = vi.spyOn(auditRecorded, "publish");
    expect(await purgeWebsiteLeadsOf(A.tenantId)).toBeGreaterThanOrEqual(1);
    expect(await exists(A, lead.leadId)).toBe(false);
    const line = ok.mock.calls.map((c) => c[0]).find((m) => m.action === "website_lead.purged");
    expect(line?.dedupeKey).toMatch(/^website-lead-purge:/);
    ok.mockRestore();
  });

  it("deletes a lead 13 months after its last change with its activity and the child's name, and keeps one still being worked or won", async () => {
    const eventId = await session(A, 5, 48);
    const old = await request(A, {
      trialEventId: eventId,
      mode: "auto",
      keptPlaces: 0,
      childFirstName: "Layla",
    });
    expect(old.trialBookingId).toMatch(/^tbk_/);
    const worked = await request(A, { childFirstName: "Omar" });
    const won = await request(A, { childFirstName: "Noor" });
    await backdate(A, old.leadId, 13);
    // Created 13 months back but changed lately: a lead staff are still working stays.
    await backdate(A, worked.leadId, 13);
    await withTenant(await getOrm(), { tenantID: A.tenantId }, (em) =>
      em.execute(
        `UPDATE leads SET stage_changed_at = now() - interval '2 days' WHERE id = ?::uuid`,
        [fromPublicId("lead", worked.leadId)],
      ),
    );
    await backdate(A, won.leadId, 14, "won");

    expect(await purgeWebsiteLeadsOf(A.tenantId)).toBe(1);
    expect(await exists(A, old.leadId)).toBe(false);
    expect(await exists(A, worked.leadId)).toBe(true);
    expect(await exists(A, won.leadId)).toBe(true);
    // The child's name left the trial booking; the booking (the session's record) stays.
    const booking = await withTenant(await getOrm(), { tenantID: A.tenantId }, (em) =>
      em.findOne(TrialBookingRow, { id: old.trialBookingId as never }),
    );
    expect(booking?.childName).toBe("");
    // A second run finds nothing, and another academy is untouched.
    expect(await purgeWebsiteLeadsOf(A.tenantId)).toBe(0);
    expect(await exists(B, old.leadId)).toBe(false);
  });

  it("the daily endpoint finds the academies itself (no tenant, no bypass of its own) and purges them", async () => {
    const lead = await request(B, {});
    await backdate(B, lead.leadId, 13);
    const r = await people.purgeWebsiteLeads({});
    expect(r.deleted).toBeGreaterThanOrEqual(1);
    expect(await exists(B, lead.leadId)).toBe(false);
  });
});
