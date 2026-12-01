import { PLAN_LIMIT_FIELD } from "@academorix/domain";
import { newPublicId } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { iam, accounts as identity, tenancy } from "~encore/clients";

import { authAs, grant, idem, testSlug } from "#lib/testing";

/*
 * The plan's staff-login limit where console access is given (a staff role grant). Starter:
 * five logins (owner decision D24, 2026-11-15); the 15-day trial runs on Pro's fifteen. Family and athlete roles are not logins; a
 * user who already signs in to the console never counts twice.
 */

let T: { tenantId: string; rootScopeId: string; rootPath: string };
let caller: ReturnType<typeof authAs>;
const give = async (subjectUserId: string, role: string) => {
  // createGrant refuses a non-member, so the subject joins the academy first.
  await identity.addMembership({
    userId: subjectUserId,
    tenantId: T.tenantId,
    personas: [],
    requireVerified: false,
  });
  return iam.createGrant(
    { idempotencyKey: idem(), subjectUserId, role, scopeId: T.rootScopeId },
    { authData: caller },
  );
};
const fields = (e: unknown) =>
  (e as { details?: { fields?: { field: string; message: string }[] } }).details?.fields ?? [];

beforeAll(async () => {
  T = await tenancy.provisionTenant({
    accountId: null,
    accountName: "Plan group",
    slug: testSlug("plan"),
    name: "Plan academy",
    businessType: "academy",
    brandColor: "#123456",
    reportingCurrency: "AED",
    sports: [],
    flags: {},
    scopeConfig: { enabled: ["academy", "branch", "team"] },
  });
  caller = authAs({ tenantID: T.tenantId, grants: [grant("owner", T.rootPath)] });
  await tenancy.setAcademyPlan({ plan: "starter", source: "self_serve" }, { authData: caller });
});

describe("Starter plan: 5 staff logins", () => {
  it("five staff logins fit; a sixth person is refused with the upgrade prompt", async () => {
    const owner = newPublicId("user");
    await give(owner, "owner");
    await give(newPublicId("user"), "coach");
    await give(newPublicId("user"), "front_desk");
    await give(newPublicId("user"), "coach");
    await give(newPublicId("user"), "coach");
    // The same person again (another role) is not a new login.
    await expect(give(owner, "finance")).resolves.toMatchObject({ role: "finance" });
    // Families and athletes are not staff logins.
    await expect(give(newPublicId("user"), "guardian")).resolves.toMatchObject({
      role: "guardian",
    });
    const e = await give(newPublicId("user"), "coach").catch((x: unknown) => x);
    expect(e).toMatchObject({ code: "failed_precondition" });
    expect((e as Error).message).toMatch(
      /Starter plan includes 5 staff logins\. Upgrade to add more/,
    );
    expect(fields(e)).toEqual([
      { field: PLAN_LIMIT_FIELD, message: "staffLogins" },
      { field: "code", message: "plan_limit_reached" },
    ]);
  });

  it("the trial runs on Pro's ten", async () => {
    await tenancy.setAcademyPlan({ plan: "pro", status: "trialing" }, { authData: caller });
    await expect(give(newPublicId("user"), "coach")).resolves.toMatchObject({ role: "coach" });
    await tenancy.setAcademyPlan({ plan: "starter" }, { authData: caller });
  });
});
