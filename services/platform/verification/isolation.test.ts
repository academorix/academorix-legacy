import { withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { verification } from "~encore/clients";

import { idem } from "../../lib/testing";
import { startSession } from "./api";
import {
  VerificationAttemptRow,
  VerificationCaseRow,
  VerificationConsentRow,
  VerificationEvidenceRow,
  VerificationPartyRow,
} from "./entities";
import { getOrm } from "./orm";
import { fakeDidit, signedEvent, verificationWorld, type VerificationWorld } from "./test-world";
import { handleProviderWebhook } from "./webhook";

/*
 * Tenant isolation (service checklist): academy B gets not_found / zero rows for academy A's
 * cases through every endpoint; a member of A sees only their own cases; client input never
 * picks the tenant; a webhook routes by our own session table, never by the body; RLS is
 * fail-closed for every tenant-owned table.
 */
describe("verification isolation", () => {
  let A: VerificationWorld;
  let B: VerificationWorld;
  let caseA: string;
  let bizA: string;
  const D = fakeDidit();

  beforeAll(async () => {
    A = await verificationWorld("vera");
    B = await verificationWorld("verb");
    caseA = (await verification.openCase({ idempotencyKey: idem(), purpose: "staff_onboarding" }, { authData: A.coach })).id;
    await verification.recordConsent(
      { id: caseA, idempotencyKey: idem(), noticeVersion: "v1", locale: "en" },
      { authData: A.coach },
    );
    await startSession(A.coach, { id: caseA, locale: "en" }, { kyc: D.provider, kyb: D.provider }, "https://c.test");
    bizA = (await verification.openCase({ idempotencyKey: idem(), purpose: "business_payouts" }, { authData: A.owner })).id;
    await verification.recordConsent(
      { id: bizA, idempotencyKey: idem(), noticeVersion: "v1", locale: "en" },
      { authData: A.owner },
    );
    await startSession(A.owner, { id: bizA, locale: "en" }, { kyc: D.provider, kyb: D.provider }, "https://c.test");
    // Key people, so the parties table has rows in A.
    await handleProviderWebhook(
      D.provider,
      ...(() => {
        const e = signedEvent(D.sessions.at(-1)!, "In Review", {
          business: true,
          decision: {
            key_people_checks: [
              { submitted: { parties: [{ uuid: "p1", entity_type: "person", role: "director", requires_verification: false }] } },
            ],
          },
        });
        return [e.headers, e.raw] as const;
      })(),
    );
  });

  it("opening twice reuses the open case", async () => {
    const again = await verification.openCase({ idempotencyKey: idem(), purpose: "staff_onboarding" }, { authData: A.coach });
    expect(again.id).toBe(caseA);
  });

  it("every endpoint: B is not_found on A's cases", async () => {
    for (const id of [caseA, bizA]) {
      for (const who of [B.owner, B.coach]) {
        await expect(verification.getCase({ id }, { authData: who })).rejects.toMatchObject({ code: "not_found" });
        await expect(
          verification.recordConsent({ id, idempotencyKey: idem(), noticeVersion: "v1", locale: "en" }, { authData: who }),
        ).rejects.toMatchObject({ code: "not_found" });
        await expect(verification.withdrawConsent({ id, idempotencyKey: idem() }, { authData: who })).rejects.toMatchObject({
          code: "not_found",
        });
        await expect(
          verification.createSession({ id, idempotencyKey: idem(), locale: "en" }, { authData: who }),
        ).rejects.toMatchObject({ code: "not_found" });
        await expect(verification.cancelCase({ id, idempotencyKey: idem() }, { authData: who })).rejects.toMatchObject({
          code: "not_found",
        });
        await expect(verification.requestDeletion({ id, idempotencyKey: idem() }, { authData: who })).rejects.toMatchObject({
          code: "not_found",
        });
      }
    }
  });

  it("lists: B sees nothing of A; A's guardian sees only their own; A's owner sees all with all=true", async () => {
    expect((await verification.listCases({ all: "true" }, { authData: B.owner })).items).toHaveLength(0);
    expect((await verification.listCases({}, { authData: A.guardian })).items).toHaveLength(0);
    const ids = (await verification.listCases({ all: "true" }, { authData: A.owner })).items.map((c) => c.id);
    expect(ids).toEqual(expect.arrayContaining([caseA, bizA]));
    // A coach asking for "all" still gets only their own.
    const coachIds = (await verification.listCases({ all: "true" }, { authData: A.coach })).items.map((c) => c.id);
    expect(coachIds).toEqual([caseA]);
  });

  it("within A: another member cannot read or drive someone else's case", async () => {
    await expect(verification.getCase({ id: caseA }, { authData: A.guardian })).rejects.toMatchObject({ code: "not_found" });
    // An admin may read (status only) but never consents or starts for the person.
    const asAdmin = await verification.getCase({ id: caseA }, { authData: A.admin });
    expect(asAdmin.facts).toBeNull();
    expect(asAdmin.mine).toBe(false);
    await expect(
      verification.recordConsent({ id: caseA, idempotencyKey: idem(), noticeVersion: "v1", locale: "en" }, { authData: A.admin }),
    ).rejects.toMatchObject({ code: "permission_denied" });
  });

  it("the internal summary answers per tenant only", async () => {
    expect((await verification.summary({ tenantId: B.tenantId, purpose: "business_payouts" })).summary).toBeNull();
    expect((await verification.summary({ tenantId: A.tenantId, purpose: "business_payouts" })).summary?.caseId).toBe(bizA);
  });

  it("direct query: withTenant(A) sees the rows, withTenant(B) none", async () => {
    const orm = await getOrm();
    for (const entity of [
      VerificationCaseRow,
      VerificationAttemptRow,
      VerificationConsentRow,
      VerificationPartyRow,
    ] as const) {
      expect(await withTenant(orm, A.owner, (em) => em.count(entity as never, {}))).toBeGreaterThan(0);
      expect(await withTenant(orm, B.owner, (em) => em.count(entity as never, {}))).toBe(0);
    }
    expect(await withTenant(orm, B.owner, (em) => em.count(VerificationEvidenceRow, {}))).toBe(0);
  });

  it("RLS is fail-closed: an unwrapped query returns zero rows", async () => {
    const orm = await getOrm();
    const rows = await orm.em
      .fork()
      .getConnection()
      .execute<{ n: number }[]>(
        "SELECT (SELECT count(*) FROM verification_cases)::int + (SELECT count(*) FROM verification_attempts)::int + (SELECT count(*) FROM verification_parties)::int + (SELECT count(*) FROM verification_consents)::int + (SELECT count(*) FROM verification_outbox)::int AS n",
      );
    expect(rows[0]?.n).toBe(0);
  });
});
