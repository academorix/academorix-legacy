import { withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { identity, tenancy, verification } from "~encore/clients";

import type { AuthData } from "../../lib/auth-data";
import { authAs, grant, idem, testSlug } from "../../lib/testing";
import { VerificationCaseRow } from "./entities";
import { getOrm } from "./orm";

/*
 * Tenant isolation (service checklist): academy B gets not_found / zero rows for academy A's
 * cases; RLS is fail-closed; a session needs the subject's consent first.
 */
async function coachIn(prefix: string): Promise<AuthData> {
  const t = await tenancy.provisionTenant({
    accountId: null,
    accountName: `${prefix} group`,
    slug: testSlug(prefix),
    name: `${prefix} academy`,
    businessType: "academy",
    brandColor: "#123456",
    reportingCurrency: "AED",
    sports: [],
    flags: {},
    scopeConfig: { enabled: ["academy", "team"] },
  });
  const u = await identity.createUser({
    email: `${testSlug("ver")}@example.test`,
    name: "Coach Carter",
    password: null,
    givenName: "Coach",
    familyName: "Carter",
  });
  return authAs({
    tenantID: t.tenantId,
    userID: u.userId,
    name: "Coach Carter",
    grants: [grant("coach", t.rootPath)],
  });
}

describe("verification isolation", () => {
  let A: AuthData;
  let B: AuthData;
  let caseA: string;

  beforeAll(async () => {
    A = await coachIn("vera");
    B = await coachIn("verb");
    const c = await verification.openCase(
      { idempotencyKey: idem(), purpose: "staff_onboarding" },
      { authData: A },
    );
    caseA = c.id;
  });

  it("opening twice reuses the open case", async () => {
    const again = await verification.openCase(
      { idempotencyKey: idem(), purpose: "staff_onboarding" },
      { authData: A },
    );
    expect(again.id).toBe(caseA);
  });

  it("get / consent / session: B is not_found on A's case", async () => {
    await expect(verification.getCase({ id: caseA }, { authData: B })).rejects.toMatchObject({
      code: "not_found",
    });
    await expect(
      verification.recordConsent(
        { id: caseA, idempotencyKey: idem(), noticeVersion: "v1", locale: "en" },
        { authData: B },
      ),
    ).rejects.toMatchObject({ code: "not_found" });
    await expect(
      verification.createSession(
        { id: caseA, idempotencyKey: idem(), locale: "en" },
        { authData: B },
      ),
    ).rejects.toMatchObject({ code: "not_found" });
  });

  it("a session needs consent first", async () => {
    await expect(
      verification.createSession(
        { id: caseA, idempotencyKey: idem(), locale: "en" },
        { authData: A },
      ),
    ).rejects.toMatchObject({ code: "failed_precondition" });
  });

  it("direct query: withTenant(A) sees the case, withTenant(B) none", async () => {
    const orm = await getOrm();
    expect(await withTenant(orm, A, (em) => em.count(VerificationCaseRow, {}))).toBeGreaterThan(0);
    expect(await withTenant(orm, B, (em) => em.count(VerificationCaseRow, {}))).toBe(0);
  });
});
