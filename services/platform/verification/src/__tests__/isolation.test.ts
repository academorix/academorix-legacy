import { newPublicId, withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { iam, identity, settings, tenancy, verification } from "~encore/clients";

import type { AuthData } from "../../../../lib/auth-data";
import { authAs, grant, idem, testSlug } from "../../../../lib/testing";
import { VerificationCaseRow } from "../database/entities/entities";
import { getOrm } from "../database/orm";

/** ACA-704: staff checks are each academy's choice, off by default; these academies turn them on. */
async function staffChecksOn(tenantID: string, rootPath: string): Promise<void> {
  await settings.putValue(
    {
      idempotencyKey: idem(),
      scope: "tenant",
      key: "verification.kyc.childContactStaff",
      value: true,
    },
    { authData: authAs({ tenantID, grants: [grant("owner", rootPath)] }) },
  );
}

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
  await staffChecksOn(t.tenantId, t.rootPath);
  const u = await identity.createUser({
    email: `${testSlug("ver")}@example.test`,
    name: "Coach Carter",
    password: null,
    givenName: "Coach",
    familyName: "Carter",
  });
  const owner = authAs({ tenantID: t.tenantId, grants: [grant("owner", t.rootPath)] });
  // A real grant in iam: requestCheck evaluates the member's own grants from iam. Only a
  // member of the academy can hold one.
  await identity.addMembership({
    userId: u.userId,
    tenantId: t.tenantId,
    personas: [],
    requireVerified: false,
  });
  await iam.createGrant(
    { idempotencyKey: idem(), subjectUserId: u.userId, role: "coach", scopeId: t.rootScopeId },
    { authData: owner },
  );
  owners.set(t.tenantId, owner);
  return authAs({
    tenantID: t.tenantId,
    userID: u.userId,
    name: "Coach Carter",
    grants: [grant("coach", t.rootPath)],
  });
}

const owners = new Map<string, AuthData>();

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

  it("requestCheck: only owner / admin, and only for a member of their academy (17.6)", async () => {
    const req = { idempotencyKey: idem(), subjectUserId: A.userID, purpose: "staff_onboarding" };
    await expect(verification.requestCheck(req, { authData: A })).rejects.toMatchObject({
      code: "permission_denied",
    });
    // The coach in A already has an open staff_onboarding case: reused, not duplicated.
    const ownerA = owners.get(A.tenantID!)!;
    expect((await verification.requestCheck(req, { authData: ownerA })).id).toBe(caseA);
    const ownerB = owners.get(B.tenantID!)!;
    await expect(
      verification.requestCheck({ ...req, idempotencyKey: idem() }, { authData: ownerB }),
    ).rejects.toMatchObject({ code: "not_found" });
  });

  it("requestCheck is scoped to the member: a branch-only admin is refused, the root admin asks (CTO 28 Nov)", async () => {
    const root = A.grantedPaths[0] ?? "";
    const branchAdmin = authAs({
      tenantID: A.tenantID,
      grants: [grant("admin", `${root}.branch_one`)],
    });
    // The coach's staff grant is on the academy's root: iam.grants.manage is asked there.
    await expect(
      verification.requestCheck(
        { idempotencyKey: idem(), subjectUserId: A.userID, purpose: "staff_onboarding" },
        { authData: branchAdmin },
      ),
    ).rejects.toMatchObject({
      code: "permission_denied",
      message: expect.stringMatching(/iam\.grants\.manage/),
    });
    // A guardian step-up for someone with no family grant is asked at the root: guardians.manage.
    await expect(
      verification.requestCheck(
        { idempotencyKey: idem(), subjectUserId: A.userID, purpose: "guardian_step_up" },
        { authData: branchAdmin },
      ),
    ).rejects.toMatchObject({
      code: "permission_denied",
      message: expect.stringMatching(/guardians\.manage/),
    });
    const rootAdmin = authAs({ tenantID: A.tenantID, grants: [grant("admin", root)] });
    expect(
      (
        await verification.requestCheck(
          { idempotencyKey: idem(), subjectUserId: A.userID, purpose: "staff_onboarding" },
          { authData: rootAdmin },
        )
      ).id,
    ).toBe(caseA);
  });

  it("requestCheck counts a custom role as staff: a root custom role plus a branch coach grant is asked at the root (CTO 28 Nov)", async () => {
    const t = await tenancy.provisionTenant({
      accountId: null,
      accountName: "verc group",
      slug: testSlug("verc"),
      name: "verc academy",
      businessType: "academy",
      brandColor: "#123456",
      reportingCurrency: "AED",
      sports: [],
      flags: {},
      scopeConfig: { enabled: ["academy", "branch", "team"] },
    });
    await staffChecksOn(t.tenantId, t.rootPath);
    const owner = authAs({ tenantID: t.tenantId, grants: [grant("owner", t.rootPath)] });
    const branch = await tenancy.saveScopeNode(
      { idempotencyKey: idem(), type: "branch", parentId: t.rootScopeId, name: "Branch one" },
      { authData: owner },
    );
    // A real member in iam: a custom role at the root (iam expands it into role-less grants) and
    // a coach grant on the branch.
    const userId = newPublicId("user");
    await identity.addMembership({
      userId,
      tenantId: t.tenantId,
      personas: [],
      requireVerified: false,
    });
    const role = await iam.createCustomRole(
      { idempotencyKey: idem(), name: `Kit managers ${idem()}`, groups: { users_access: "read" } },
      { authData: owner },
    );
    for (const g of [
      { role: `custom:${role.id}`, scopeId: t.rootScopeId },
      { role: "coach", scopeId: branch.id },
    ])
      await iam.createGrant(
        { idempotencyKey: idem(), subjectUserId: userId, ...g },
        { authData: owner },
      );
    const req = { subjectUserId: userId, purpose: "staff_onboarding" };
    // The branch's admin holds iam.grants.manage on the branch only, not at the root where the
    // custom role sits: refused.
    const branchAdmin = authAs({ tenantID: t.tenantId, grants: [grant("admin", branch.path)] });
    await expect(
      verification.requestCheck({ ...req, idempotencyKey: idem() }, { authData: branchAdmin }),
    ).rejects.toMatchObject({
      code: "permission_denied",
      message: expect.stringMatching(/iam\.grants\.manage/),
    });
    const rootAdmin = authAs({ tenantID: t.tenantId, grants: [grant("admin", t.rootPath)] });
    const asked = await verification.requestCheck(
      { ...req, idempotencyKey: idem() },
      { authData: rootAdmin },
    );
    expect(asked.purpose).toBe("staff_onboarding");
  });

  it("badges: no case = not verified; another academy's members read as not verified", async () => {
    const mine = await verification.badges({ userIds: A.userID }, { authData: A });
    expect(mine.items).toEqual([{ userId: A.userID, verified: false, verifiedAt: null }]);
    const other = await verification.badges({ userIds: A.userID }, { authData: B });
    expect(other.items[0]!.verified).toBe(false);
  });

  it("mine (17.6): only the caller's own checks in the active academy", async () => {
    const mine = await verification.myCases({ authData: A });
    expect(mine.items.map((c) => c.id)).toEqual([caseA]);
    expect(mine.items[0]).toMatchObject({ purpose: "staff_onboarding", consented: false });
    // The owner who asked is not the subject, and academy B sees nothing of A's.
    expect((await verification.myCases({ authData: owners.get(A.tenantID!)! })).items).toEqual([]);
    expect((await verification.myCases({ authData: B })).items).toEqual([]);
  });

  it("direct query: withTenant(A) sees the case, withTenant(B) none", async () => {
    const orm = await getOrm();
    expect(await withTenant(orm, A, (em) => em.count(VerificationCaseRow, {}))).toBeGreaterThan(0);
    expect(await withTenant(orm, B, (em) => em.count(VerificationCaseRow, {}))).toBe(0);
  });
});
