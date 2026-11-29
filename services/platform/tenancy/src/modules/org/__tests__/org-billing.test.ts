import { newPublicId, withGlobal } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { tenancy } from "~encore/clients";

import { authAs, grant, testSlug } from "../../../../../../lib/testing";
import { AccountMemberRow, TenantRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";

/*
 * Organization billing preview (row 2.72): the organization's usage against its plan, the add-on
 * quote shown before a new branch, one invoice with a line per academy / branch, and the
 * organization owner / admin gate.
 */

async function academy(label: string) {
  const t = await tenancy.provisionTenant({
    accountId: null,
    accountName: `Org ${label}`,
    slug: testSlug(label),
    name: `Org ${label}`,
    businessType: "academy",
    brandColor: "#123456",
    reportingCurrency: "AED",
    sports: [],
    flags: {},
    scopeConfig: { enabled: ["academy", "branch", "team"] },
  });
  const userID = newPublicId("user");
  const owner = authAs({ tenantID: t.tenantId, userID, grants: [grant("owner", t.rootPath)] });
  await tenancy.setAcademyPlan({ plan: "starter", status: "active" }, { authData: owner });
  return { ...t, owner, userID };
}

async function addMember(tenantId: string, userId: string, role: string) {
  await withGlobal(await getOrm(), async (em) => {
    const t = await em.findOneOrFail(TenantRow, { id: tenantId as never });
    em.create(AccountMemberRow, {
      accountId: t.accountId as never,
      userId,
      role,
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    await em.flush();
  });
}

describe("GET /account/billing", () => {
  let A: Awaited<ReturnType<typeof academy>>;

  beforeAll(async () => {
    A = await academy("orgbill");
    await addMember(A.tenantId, A.userID, "owner");
  });

  it("shows the organization's usage, the add-on quote and one invoice", async () => {
    const b = await tenancy.organizationBilling({ authData: A.owner });
    expect(b.plan).toBe("starter");
    expect(b.limits).toMatchObject({ academies: 1, branches: 1 });
    expect(b.usage.academies).toBe(1);
    expect(b.invoices).toHaveLength(1);
    const [inv] = b.invoices;
    expect(inv!.billingEntityId).toBeNull();
    expect(inv!.lines[0]).toMatchObject({ kind: "plan", amountMinor: 24_900 });
    expect(inv!.lines.filter((l) => l.kind === "academy")).toHaveLength(1);
    expect(inv!.lines.filter((l) => l.kind === "branch")).toHaveLength(b.usage.branches);
    // Starter includes one branch: the next one is an add-on seat once that one exists.
    expect(b.nextAddOn.branch.seats).toBe(b.usage.branches >= 1 ? 1 : 0);
  });

  it("refuses a caller who is not an owner or admin of the organization", async () => {
    const viewer = newPublicId("user");
    await addMember(A.tenantId, viewer, "viewer");
    const auth = authAs({
      tenantID: A.tenantId,
      userID: viewer,
      grants: [grant("owner", A.rootPath)],
    });
    await expect(tenancy.organizationBilling({ authData: auth })).rejects.toMatchObject({
      code: "permission_denied",
    });
  });

  it("refuses a caller without settings.billing.manage", async () => {
    const coach = authAs({
      tenantID: A.tenantId,
      userID: A.userID,
      grants: [grant("coach", A.rootPath)],
    });
    await expect(tenancy.organizationBilling({ authData: coach })).rejects.toMatchObject({
      code: "permission_denied",
    });
  });
});
