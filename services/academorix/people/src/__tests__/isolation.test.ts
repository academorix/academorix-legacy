import { withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { people } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { AthleteConsentRow, AthleteRow } from "../database/entities/entities";
import { getOrm } from "../database/orm";
import { buildTestWorld, draft, idem, untilSafetyKnowsGuardian, type TestWorld } from "./testing";

/*
 * Tenant isolation: tenant B gets not_found / zero rows for tenant A's athletes, documents,
 * enrollments, transfers and CRM rows on list, get, update and delete; RLS is fail-closed and
 * the ORM refuses a tenant query outside withTenant.
 */
describe("people isolation", () => {
  let A: TestWorld;
  let B: TestWorld;
  let athleteId = "";
  let documentId = "";
  let enrollmentId = "";
  let leadId = "";
  let guardianUserId = "";

  beforeAll(async () => {
    A = await buildTestWorld("a");
    B = await buildTestWorld("b");
    const r = await people.createAthlete(draft(A.teams.u10.id), { authData: A.frontDesk });
    athleteId = r.athlete.id;
    documentId = r.documents[0]!.id;
    enrollmentId = r.enrollment!.id;
    guardianUserId = r.guardians[0]!.userId;
    await A.claim(guardianUserId); // spec 052: the link is active once the invite is claimed
    const l = await people.createLead(
      {
        idempotencyKey: idem(),
        source: "walk_in",
        contact: { firstName: "Lina", lastName: "Saeed", email: "lina@example.com" },
        marketingConsent: false,
      },
      { authData: A.frontDesk },
    );
    leadId = l.id;
  });

  it("list: B sees none of A's athletes, transfers, leads or registrations", async () => {
    const page = await people.listAthletes({}, { authData: B.owner });
    expect(page.items.map((x) => x.athlete.id)).not.toContain(athleteId);
    const board = await people.leadBoard({}, { authData: B.owner });
    expect(board.leads.map((l) => l.id)).not.toContain(leadId);
    // ⌘K lead search (row 2.69): A finds the lead by name; B gets zero hits for A's term.
    const mine = await people.searchLeads({ q: "lina sae" }, { authData: A.owner });
    expect(mine.items.map((h) => h.id)).toContain(leadId);
    expect((await people.searchLeads({ q: "lina sae" }, { authData: B.owner })).items).toEqual([]);
    expect((await people.listTransfers({}, { authData: B.owner })).transfers).toEqual([]);
    expect((await people.listRegistrations({}, { authData: B.owner })).registrations).toEqual([]);
  });

  it("get: B reading A's athlete, profile, timeline or lead is not_found", async () => {
    for (const call of [
      () => people.getAthlete({ id: athleteId }, { authData: B.owner }),
      () => people.athleteProfile({ id: athleteId }, { authData: B.owner }),
      () => people.athleteTimeline({ id: athleteId }, { authData: B.owner }),
      () => people.getLead({ id: leadId }, { authData: B.owner }),
    ])
      await expect(call()).rejects.toMatchObject({ code: "not_found" });
  });

  it("update: B changing A's athlete, document, enrollment or lead is not_found", async () => {
    await expect(
      people.updateAthlete(
        { idempotencyKey: idem(), id: athleteId, patch: { firstName: "X" } },
        { authData: B.owner },
      ),
    ).rejects.toMatchObject({ code: "not_found" });
    await expect(
      people.verifyDocument({ idempotencyKey: idem(), documentId }, { authData: B.owner }),
    ).rejects.toMatchObject({ code: "not_found" });
    await expect(
      people.endEnrollment(
        { idempotencyKey: idem(), enrollmentId, reason: "left" },
        { authData: B.owner },
      ),
    ).rejects.toMatchObject({ code: "not_found" });
    await expect(
      people.moveLead(
        { idempotencyKey: idem(), id: leadId, to: "contacted" },
        { authData: B.owner },
      ),
    ).rejects.toMatchObject({ code: "not_found" });
  });

  it("delete: B unlinking A's guardian or archiving A's athlete fails", async () => {
    await expect(
      people.removeGuardianLink(
        { idempotencyKey: idem(), athleteId, userId: guardianUserId },
        { authData: B.owner },
      ),
    ).rejects.toMatchObject({ code: "not_found" });
    const r = await people.archiveAthletes(
      { idempotencyKey: idem(), ids: [athleteId], reason: "x" },
      { authData: B.owner },
    );
    expect(r.archived).toEqual([]);
    expect(r.failed[0]!.reason).toMatch(/not found/);
  });

  it("family reads are scoped by guardian links: A's guardian sees nothing in B", async () => {
    const mine = await people.family({ authData: A.guardianAuth(guardianUserId) });
    expect(mine.children.map((c) => c.athlete.id)).toEqual([athleteId]);
    const other = await people.family({ authData: B.guardianAuth(guardianUserId) });
    expect(other.children).toEqual([]);
  });

  it("consents (ACA-2584): B can't answer for A's child, and A's Consent Centre mirror stays in A", async () => {
    // A's guardian answers in A; the mirror row exists under A's tenant only.
    await untilSafetyKnowsGuardian(athleteId, A.guardianAuth(guardianUserId));
    await people.setConsents(
      { idempotencyKey: idem(), athleteId, consents: { photo: true } },
      { authData: A.guardianAuth(guardianUserId) },
    );
    await vi.waitFor(async () => {
      const n = await withTenant(await getOrm(), { tenantID: A.tenantId }, (em) =>
        em.count(AthleteConsentRow, { athleteId }),
      );
      expect(n).toBeGreaterThan(0);
    });
    // The same person acting in B, and B's owner, reach nothing of A's child.
    await expect(
      people.setConsents(
        { idempotencyKey: idem(), athleteId, consents: { photo: false } },
        { authData: B.guardianAuth(guardianUserId) },
      ),
    ).rejects.toMatchObject({ code: "not_found" });
    await expect(
      people.setConsents(
        { idempotencyKey: idem(), athleteId, consents: { photo: false } },
        { authData: B.owner },
      ),
    ).rejects.toMatchObject({ code: "not_found" });
    expect(
      await withTenant(await getOrm(), { tenantID: B.tenantId }, (em) =>
        em.count(AthleteConsentRow, { athleteId }),
      ),
    ).toBe(0);
    // A's answer is unchanged by B's attempts.
    const p = await people.athleteProfile({ id: athleteId }, { authData: A.owner });
    expect(p.consents.photo).toMatchObject({ granted: true, basis: "person" });
  });

  it("RLS fail-closed: a query without withTenant sees zero rows", async () => {
    const orm = await getOrm();
    for (const t of [
      "athletes",
      "guardian_links",
      "athlete_documents",
      "enrollments",
      "leads",
      // ACA-2584: the Consent Centre mirror (A's row exists from the test above)
      "athlete_consents",
    ]) {
      const rows = await orm.em
        .fork()
        .getConnection()
        .execute(`SELECT count(*)::int AS n FROM ${t}`);
      expect({ t, n: rows[0]?.n }).toEqual({ t, n: 0 });
    }
  });

  it("ORM guard: a tenant entity query outside withTenant is refused", async () => {
    const orm = await getOrm();
    await expect(orm.em.fork().find(AthleteRow, {})).rejects.toThrow(/filter 'tenant'/);
  });

  it("scope filter: a branch manager lists only their branch's athletes", async () => {
    const other = await people.createAthlete(draft(A.teams.u10b.id), { authData: A.frontDesk });
    const page = await people.listAthletes({}, { authData: A.branchManager });
    const ids = page.items.map((x) => x.athlete.id);
    expect(ids).toContain(athleteId);
    expect(ids).not.toContain(other.athlete.id);
    await expect(
      people.getAthlete({ id: other.athlete.id }, { authData: A.branchManager }),
    ).rejects.toMatchObject({ code: "not_found" });
    const orm = await getOrm();
    const all = await withTenant(orm, { tenantID: A.tenantId }, (em) => em.find(AthleteRow, {}));
    expect(all.length).toBeGreaterThanOrEqual(2);
  });

  it("presence admission (row 2.65): read relation only, per tenant and branch", async () => {
    const access = (id: string, authData: AuthData) =>
      people.athleteRecordAccess({ id }, { authData }).then((r) => r.readable);
    const other = await people.createAthlete(draft(A.teams.u10b.id), { authData: A.frontDesk });
    // Two admins on the same athlete are both admitted.
    expect(await access(athleteId, A.owner)).toBe(true);
    expect(await access(athleteId, A.frontDesk)).toBe(true);
    // The linked guardian reads it; a guardian of no child here does not.
    expect(await access(athleteId, A.guardianAuth(guardianUserId))).toBe(true);
    expect(await access(athleteId, A.guardianAuth("usr_01JNOTAGUARDIAN"))).toBe(false);
    // A branch-limited manager is refused another branch's athlete; another tenant sees nothing.
    expect(await access(athleteId, A.branchManager)).toBe(true);
    expect(await access(other.athlete.id, A.branchManager)).toBe(false);
    expect(await access(athleteId, B.owner)).toBe(false);
    expect(await access("ath_malformed", A.owner)).toBe(false);
  });
});
